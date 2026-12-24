// Fábrica del pool de PostgreSQL de un servicio (cada servicio tiene su propia base).
const { Pool } = require('pg');

function createPool({ logger, env = process.env } = {}) {
    const pool = new Pool({
        host: env.DB_HOST,
        port: Number(env.DB_PORT || 5432),
        user: env.DB_USER,
        password: env.DB_PASSWORD,
        database: env.DB_NAME,
        connectionTimeoutMillis: 2000
    });

    // El pool descarta la conexión inactiva que se perdió y puede volver a conectar.
    pool.on('error', () => {
        logger?.error('Se perdió una conexión inactiva de PostgreSQL', {
            type: 'application', event: 'postgres_idle_connection_failed'
        });
    });
    return pool;
}

// Consulta mínima para /health/ready.
async function pingDatabase(pool) {
    await pool.query({ text: 'SELECT NOW()', query_timeout: 1500 });
}

module.exports = { createPool, pingDatabase };
