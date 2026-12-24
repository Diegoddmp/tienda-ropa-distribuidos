#!/usr/bin/env node
// Separa la base única heredada (tienda_ropa) en las tres bases por servicio:
//   auth_db    ← roles, usuarios, direcciones, auditoria_eventos
//   catalog_db ← categorias, productos, variantes_producto (sin stock)
//   sales_db   ← inventario (stock de variantes_producto), pedidos, detalle, historial,
//                movimientos, carritos, notificaciones, eventos_outbox
//
// Garantías:
// - El origen se lee en una transacción REPEATABLE READ READ ONLY: nunca se escribe en él.
// - Si alguna base destino ya tiene datos de negocio, el script se detiene sin cambiar nada.
// - Las tres bases destino se escriben en transacciones abiertas a la vez; se verifican
//   conteos, stock total y total vendido y solo entonces se confirman. Cualquier
//   diferencia deshace las tres.
// - --dry-run hace todo el trabajo y la verificación, y al final deshace.
//
// Se ejecuta dentro de la imagen de Sales (tiene node y pg) con compose.restore.yaml:
//   docker compose -p <proyecto> -f compose.yaml -f compose.restore.yaml --profile separacion run --rm separar-bases [--dry-run]
'use strict';

// Se ejecuta dentro de la imagen de Sales: pg y las migraciones vienen de @tienda/shared.
const SHARED = process.env.SHARED_DIR || '/app/packages/shared';
const { Client } = require(require.resolve('pg', { paths: [SHARED] }));
const { aplicarMigraciones } = require(SHARED);

const DRY_RUN = process.argv.includes('--dry-run');
const LOTE = 500;

const PLAN = {
    auth: ['roles', 'usuarios', 'direcciones', 'auditoria_eventos'],
    catalog: ['categorias', 'productos', 'variantes_producto'],
    sales: [
        'pedidos', 'detalle_pedido', 'historial_estado_pedido', 'movimientos_inventario',
        'carritos', 'carrito_detalle', 'notificaciones', 'eventos_outbox'
    ]
};
// Tablas que las migraciones siembran (roles y categorías base). Se reemplazan por las del origen.
const SEMBRADAS = { auth: ['roles'], catalog: ['categorias'], sales: [] };
const MIGRACIONES = {
    auth: process.env.AUTH_MIGRATIONS || '/migraciones/auth',
    catalog: process.env.CATALOG_MIGRATIONS || '/migraciones/catalog',
    sales: process.env.SALES_MIGRATIONS || '/app/services/sales/migrations'
};

const logger = {
    info: (mensaje, datos) => console.log(`  · ${mensaje}${datos?.migration ? `: ${datos.migration}` : ''}`),
    warn: (mensaje) => console.warn(`  ! ${mensaje}`),
    error: (mensaje, datos) => console.error(`  ✗ ${mensaje}${datos?.migration ? `: ${datos.migration}` : ''}`)
};

function conexion(prefijo) {
    const host = process.env[`${prefijo}_DB_HOST`];
    const password = process.env[`${prefijo}_DB_PASSWORD`];
    if (!host || !password) throw new Error(`Faltan ${prefijo}_DB_HOST o ${prefijo}_DB_PASSWORD`);
    return new Client({
        host,
        port: Number(process.env[`${prefijo}_DB_PORT`] || 5432),
        user: process.env[`${prefijo}_DB_USER`],
        database: process.env[`${prefijo}_DB_NAME`],
        password,
        application_name: 'separar-bases'
    });
}

const ident = (nombre) => `"${nombre.replaceAll('"', '""')}"`;

async function columnas(cliente, tabla) {
    const { rows } = await cliente.query(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`, [tabla]);
    return rows.map((f) => f.column_name);
}

async function contar(cliente, tabla) {
    const { rows } = await cliente.query(`SELECT COUNT(*)::bigint AS n FROM ${ident(tabla)}`);
    return Number(rows[0].n);
}

// Un pool de un solo cliente para reutilizar aplicarMigraciones (usa connect/release).
function poolDe(cliente) {
    return { connect: async () => Object.assign(cliente, { release: () => {} }) };
}

async function copiarTabla(origen, destino, tabla, { columnasOrigen, columnasDestino, consulta }) {
    const comunes = columnasDestino.filter((c) => columnasOrigen.includes(c));
    const omitidas = columnasOrigen.filter((c) => !columnasDestino.includes(c));
    const lista = comunes.map(ident).join(', ');
    const sql = consulta || `SELECT ${lista} FROM ${ident(tabla)} ORDER BY 1`;
    const { rows } = await origen.query(sql);
    for (let i = 0; i < rows.length; i += LOTE) {
        const lote = rows.slice(i, i + LOTE);
        await destino.query(
            `INSERT INTO ${ident(tabla)} (${lista})
             SELECT ${lista} FROM json_populate_recordset(NULL::${ident(tabla)}, $1::json)`,
            [JSON.stringify(lote)]);
    }
    // Las secuencias continúan después del mayor id copiado.
    if (comunes.includes('id')) {
        await destino.query(
            `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL)
               FROM ${ident(tabla)}`, [tabla]);
    }
    return { filas: rows.length, omitidas };
}

async function main() {
    console.log(`Separación de la base heredada${DRY_RUN ? ' (simulación: se deshará al final)' : ''}`);
    const origen = conexion('LEGACY');
    const destinos = { auth: conexion('AUTH'), catalog: conexion('CATALOG'), sales: conexion('SALES') };
    const todos = [origen, ...Object.values(destinos)];
    let abiertas = false;

    try {
        for (const c of todos) await c.connect();

        // 1. Origen: instantánea consistente y de solo lectura.
        await origen.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const tablasOrigen = new Set((await origen.query(
            `SELECT table_name FROM information_schema.tables
              WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`)).rows.map((f) => f.table_name));
        const requeridas = [...Object.values(PLAN).flat()];
        const faltantes = requeridas.filter((t) => !tablasOrigen.has(t));
        if (faltantes.length) {
            throw new Error(`La base de origen no tiene el esquema esperado. Faltan: ${faltantes.join(', ')}`);
        }
        if (!(await columnas(origen, 'variantes_producto')).includes('stock')) {
            throw new Error('variantes_producto del origen no tiene la columna stock');
        }

        // 2. Destinos: esquema al día (mismas migraciones que usan los servicios).
        console.log('Migraciones de destino:');
        for (const [servicio, cliente] of Object.entries(destinos)) {
            await aplicarMigraciones(poolDe(cliente), MIGRACIONES[servicio], logger);
        }

        // 3. Los destinos deben estar vacíos (salvo las filas sembradas por migración).
        const ocupadas = [];
        for (const [servicio, cliente] of Object.entries(destinos)) {
            const tablas = servicio === 'sales' ? [...PLAN.sales, 'inventario', 'pagos'] : PLAN[servicio];
            for (const tabla of tablas) {
                if (SEMBRADAS[servicio].includes(tabla)) continue;
                const n = await contar(cliente, tabla);
                if (n > 0) ocupadas.push(`${servicio}.${tabla} (${n})`);
            }
        }
        if (ocupadas.length) {
            throw new Error(`Las bases destino ya tienen datos; no se copia nada: ${ocupadas.join(', ')}`);
        }

        // 4. Copia dentro de transacciones abiertas en los tres destinos.
        for (const cliente of Object.values(destinos)) await cliente.query('BEGIN');
        abiertas = true;
        const resumen = [];

        for (const [servicio, cliente] of Object.entries(destinos)) {
            for (const tabla of SEMBRADAS[servicio]) await cliente.query(`DELETE FROM ${ident(tabla)}`);
            for (const tabla of PLAN[servicio]) {
                const r = await copiarTabla(origen, cliente, tabla, {
                    columnasOrigen: await columnas(origen, tabla),
                    columnasDestino: await columnas(cliente, tabla)
                });
                resumen.push({ base: servicio, tabla, filas: r.filas, omitidas: r.omitidas.join(', ') || '—' });
            }
        }

        // Stock: de variantes_producto (origen) a inventario (Sales).
        const inv = await copiarTabla(origen, destinos.sales, 'inventario', {
            columnasOrigen: ['variante_id', 'producto_id', 'stock'],
            columnasDestino: ['variante_id', 'producto_id', 'stock'],
            consulta: 'SELECT id AS variante_id, producto_id, stock FROM variantes_producto ORDER BY id'
        });
        resumen.push({ base: 'sales', tabla: 'inventario', filas: inv.filas, omitidas: '—' });
        console.table(resumen);

        // 5. Verificación antes de confirmar.
        const errores = [];
        for (const [servicio, cliente] of Object.entries(destinos)) {
            for (const tabla of PLAN[servicio]) {
                const [a, b] = [await contar(origen, tabla), await contar(cliente, tabla)];
                if (a !== b) errores.push(`${tabla}: origen ${a}, destino ${b}`);
            }
        }
        const unaFila = async (c, sql) => (await c.query(sql)).rows[0].v;
        const comparar = async (nombre, sqlOrigen, cliente, sqlDestino) => {
            const [a, b] = [await unaFila(origen, sqlOrigen), await unaFila(cliente, sqlDestino)];
            console.log(`  ${nombre}: origen ${a} · destino ${b}`);
            if (String(a) !== String(b)) errores.push(`${nombre}: origen ${a}, destino ${b}`);
        };
        console.log('Verificación:');
        await comparar('variantes con stock', 'SELECT COUNT(*)::text v FROM variantes_producto',
            destinos.sales, 'SELECT COUNT(*)::text v FROM inventario');
        await comparar('stock total', 'SELECT COALESCE(SUM(stock),0)::text v FROM variantes_producto',
            destinos.sales, 'SELECT COALESCE(SUM(stock),0)::text v FROM inventario');
        await comparar('total vendido', 'SELECT COALESCE(SUM(total),0)::text v FROM pedidos',
            destinos.sales, 'SELECT COALESCE(SUM(total),0)::text v FROM pedidos');
        await comparar('usuarios administradores',
            `SELECT COUNT(*)::text v FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE r.nombre = 'administrador'`,
            destinos.auth,
            `SELECT COUNT(*)::text v FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE r.nombre = 'administrador'`);

        if (errores.length) throw new Error(`La verificación falló; se deshace todo:\n  ${errores.join('\n  ')}`);

        if (DRY_RUN) {
            for (const cliente of Object.values(destinos)) await cliente.query('ROLLBACK');
            abiertas = false;
            console.log('Simulación correcta. No se confirmó ningún cambio.');
        } else {
            const confirmadas = [];
            try {
                for (const [servicio, cliente] of Object.entries(destinos)) {
                    await cliente.query('COMMIT');
                    confirmadas.push(servicio);
                }
            } catch (error) {
                if (confirmadas.length) {
                    error.message += `. ATENCIÓN: ya se confirmaron ${confirmadas.join(', ')}; ` +
                        'recrea los volúmenes destino de este proyecto antes de repetir.';
                }
                throw error;
            }
            abiertas = false;
            console.log('Separación confirmada en auth_db, catalog_db y sales_db.');
        }
        await origen.query('ROLLBACK');
    } catch (error) {
        if (abiertas) {
            for (const cliente of Object.values(destinos)) await cliente.query('ROLLBACK').catch(() => {});
        }
        await origen.query('ROLLBACK').catch(() => {});
        console.error(`ERROR: ${error.message}`);
        process.exitCode = 1;
    } finally {
        await Promise.all(todos.map((c) => c.end().catch(() => {})));
    }
}

main();
