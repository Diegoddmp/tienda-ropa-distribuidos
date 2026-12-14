const { Pool } = require('pg');

const pool = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    connectionTimeoutMillis: 2000
});

// El pool descarta la conexión inactiva que se perdió y puede volver a conectar.
pool.on('error', () => {});

module.exports = { pool };
