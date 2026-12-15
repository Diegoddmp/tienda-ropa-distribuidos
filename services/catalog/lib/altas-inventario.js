const { AppError } = require('./http-errors');
const { registrarStockInicial, avisarInventarioDisponible } = require('./inventario');
const { logger } = require('./logger');
const { rollback } = require('./rollback');

async function encolarInventario(cliente, producto, variantes, usuario, habilitaProducto) {
    const filas = variantes.map(({ id, stock }) => ({ variante_id: id, producto_id: producto, stock }));
    const r = await cliente.query(
        'INSERT INTO altas_inventario (producto_id, variantes, usuario_id, habilita_producto) VALUES ($1, $2, $3, $4) RETURNING id',
        [producto, JSON.stringify(filas), usuario, habilitaProducto]
    );
    return r.rows[0].id;
}

// El trabajo y las variantes sobreviven juntos al COMMIT de Catalog.
// Hasta recibir la confirmación de Sales, la compensación es mantenerlos fuera de venta.
async function procesarAlta(pool, id = null) {
    const cliente = await pool.connect();
    let trabajo;
    let errorConexion;
    try {
        await cliente.query('BEGIN');
        const r = await cliente.query(
            `SELECT * FROM altas_inventario WHERE reintentar_en <= NOW()
             AND ($1::bigint IS NULL OR id = $1)
             ORDER BY reintentar_en, id LIMIT 1 FOR UPDATE SKIP LOCKED`, [id]
        );
        trabajo = r.rows[0];
        if (!trabajo) {
            await cliente.query('COMMIT');
            return id != null && (await cliente.query('SELECT 1 FROM altas_inventario WHERE id = $1', [id])).rowCount === 0;
        }
        await registrarStockInicial(trabajo.variantes, Number(trabajo.usuario_id));
        await cliente.query(
            'UPDATE variantes_producto SET inventario_pendiente = FALSE WHERE id = ANY($1::integer[])',
            [trabajo.variantes.map((v) => v.variante_id)]
        );
        if (trabajo.habilita_producto) {
            await cliente.query('UPDATE productos SET inventario_pendiente = FALSE WHERE id = $1', [trabajo.producto_id]);
        }
        await cliente.query('DELETE FROM altas_inventario WHERE id = $1', [trabajo.id]);
        await cliente.query('COMMIT');
    } catch (error) {
        errorConexion = await rollback(cliente, 'sync_initial_inventory');
        if (!trabajo) throw error;
        logger.warn('Alta de inventario pendiente', { type: 'application', event: 'inventory_sync_pending', status: error.status });
    } finally {
        cliente.release(errorConexion);
    }

    if (trabajo && errorConexion) return false;
    if (!trabajo) return false;
    // Una recuperación concurrente puede haber completado el trabajo.
    const quedaPendiente = await pool.query(
        "UPDATE altas_inventario SET reintentar_en = NOW() + INTERVAL '3 seconds' WHERE id = $1 RETURNING id",
        [trabajo.id]
    );
    if (quedaPendiente.rowCount) return false;
    await avisarInventarioDisponible();
    return true;
}

function sincronizarAltas(pool) {
    let enCurso = false;
    const timer = setInterval(async () => {
        if (enCurso) return;
        enCurso = true;
        try {
            await procesarAlta(pool);
        } catch {
            logger.warn('No se pudo consultar la cola de inventario', { type: 'application', event: 'inventory_queue_unavailable' });
        } finally {
            enCurso = false;
        }
    }, 1000);
    timer.unref();
    return timer;
}

async function asegurarInventarioListo(pool, id) {
    try {
        return await procesarAlta(pool, id);
    } catch (error) {
        if (!(error instanceof AppError)) logger.warn('Alta pendiente de recuperación', { type: 'application', event: 'inventory_sync_pending' });
        return false;
    }
}

module.exports = { encolarInventario, asegurarInventarioListo, sincronizarAltas };
