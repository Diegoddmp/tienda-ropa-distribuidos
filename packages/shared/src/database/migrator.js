// Migraciones SQL versionadas de la base propia del servicio.
// Lo usa cada servicio con su propia carpeta migrations/ y su propia base.
// - Archivos NNN_descripcion.sql, aplicados en orden y una sola vez (tabla schema_migrations).
// - Cada archivo corre en su propia transacción: si falla, no queda aplicado a medias.
// - Un bloqueo consultivo evita que dos réplicas migren a la vez.
// - Sirve tanto para una base nueva como para una existente: solo aplica lo pendiente.
const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

const ARCHIVO = /^\d{3}_[a-z0-9_-]+\.sql$/i;
const BLOQUEO = 7_270_001;

async function aplicarMigraciones(pool, carpeta, logger) {
    const archivos = readdirSync(carpeta).filter((nombre) => ARCHIVO.test(nombre)).sort();
    const cliente = await pool.connect();
    let errorConexion;
    try {
        await cliente.query('SELECT pg_advisory_lock($1)', [BLOQUEO]);
        await cliente.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version VARCHAR(120) PRIMARY KEY,
                aplicada_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`);
        const { rows } = await cliente.query('SELECT version FROM schema_migrations');
        const aplicadas = new Set(rows.map((fila) => fila.version));
        const nuevas = [];

        for (const archivo of archivos) {
            if (aplicadas.has(archivo)) continue;
            const sql = readFileSync(join(carpeta, archivo), 'utf8');
            await cliente.query('BEGIN');
            try {
                await cliente.query(sql);
                await cliente.query('INSERT INTO schema_migrations (version) VALUES ($1)', [archivo]);
                await cliente.query('COMMIT');
            } catch (error) {
                await cliente.query('ROLLBACK').catch((e) => { errorConexion = e; });
                logger.error('No se pudo aplicar una migración', {
                    type: 'application', event: 'migration_failed', migration: archivo
                });
                throw error;
            }
            nuevas.push(archivo);
            logger.info('Migración aplicada', { type: 'application', event: 'migration_applied', migration: archivo });
        }
        if (!nuevas.length) {
            logger.info('Base de datos al día', { type: 'application', event: 'migrations_up_to_date', total: archivos.length });
        }
        return nuevas;
    } finally {
        await cliente.query('SELECT pg_advisory_unlock($1)', [BLOQUEO]).catch(() => {});
        cliente.release(errorConexion);
    }
}

// Reintenta mientras PostgreSQL termina de arrancar (por ejemplo, tras un reinicio).
async function migrarAlIniciar(pool, carpeta, logger, { intentos = 15, esperaMs = 2000 } = {}) {
    for (let intento = 1; ; intento++) {
        try {
            return await aplicarMigraciones(pool, carpeta, logger);
        } catch (error) {
            const conexion = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', '57P03'].includes(error.code) ||
                /timeout|terminated/i.test(error.message || '');
            if (!conexion || intento >= intentos) throw error;
            logger.warn('Base de datos aún no disponible para migrar', {
                type: 'application', event: 'migration_waiting', attempt: intento
            });
            await new Promise((r) => setTimeout(r, esperaMs));
        }
    }
}

module.exports = { aplicarMigraciones, migrarAlIniciar };
