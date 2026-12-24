// Nombres de colecciones e índices de la base `observability` (MongoDB).
const { RETENCION_DIAS } = require('../../domain/logRecord');

const COLECCIONES = Object.freeze({ LOGS: 'logs', OFFSETS: 'ingest_offsets' });

const INDICES = Object.freeze({
    [COLECCIONES.LOGS]: [
        // TTL: MongoDB borra los registros con más de 14 días (misma retención que los archivos).
        { key: { timestamp: -1 }, name: 'timestamp_ttl', expireAfterSeconds: RETENCION_DIAS * 86_400 },
        { key: { service: 1, timestamp: -1 }, name: 'service_timestamp' },
        { key: { level: 1, timestamp: -1 }, name: 'level_timestamp' },
        { key: { event: 1 }, name: 'event' },
        { key: { requestId: 1 }, name: 'requestId' }
    ],
    [COLECCIONES.OFFSETS]: [
        { key: { service: 1, dia: 1 }, name: 'service_dia' }
    ]
});

/**
 * Crea los índices (idempotente). Cada índice se crea por separado: si uno falla
 * (por ejemplo, existe con otras opciones) los demás se crean igual.
 * @returns {Promise<string[]>} nombres de los índices que no se pudieron crear
 */
async function asegurarIndices(db) {
    const tareas = Object.entries(INDICES).flatMap(([coleccion, indices]) =>
        indices.map(({ key, ...opciones }) => db.collection(coleccion).createIndex(key, opciones).then(() => null, () => opciones.name))
    );
    return (await Promise.all(tareas)).filter(Boolean);
}

module.exports = { COLECCIONES, INDICES, asegurarIndices };
