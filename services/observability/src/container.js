// Composition Root de Observability: el ÚNICO lugar donde se crean las dependencias y se conectan.
// Aquí se elige la estrategia de almacenamiento de logs (patrón Strategy):
//   - con MONGO_URL → MongoLogStore + LogIngestor (archivos → MongoDB cada LOG_INGEST_INTERVAL_MS)
//   - sin MONGO_URL → FileLogStore (lee los archivos directamente; modo local y pruebas)
// Para probar basta con pasar sustitutos en `overrides` (por ejemplo, un logStore en memoria).
const { createAuthMiddleware, SessionChecker } = require('@tienda/shared');
const { config } = require('./config/env');
const { logger } = require('./config/logger');

const { fuentesDesdeEntorno, LogDirectory } = require('./infrastructure/files/logSources');
const { MongoConnection } = require('./infrastructure/mongo/MongoConnection');
const { LogIngestor } = require('./infrastructure/ingest/LogIngestor');
const { asegurarIndices } = require('./repositories/mongo/collections');
const { MENSAJE_NO_DISPONIBLE } = require('./repositories/mongo/mongoErrors');
const { FileLogStore } = require('./repositories/FileLogStore');
const { MongoLogStore } = require('./repositories/MongoLogStore');
const { IngestRepository } = require('./repositories/IngestRepository');
const { LogQueryService } = require('./services/LogQueryService');
const { LogController } = require('./controllers/LogController');

function crearConexionMongo() {
    return new MongoConnection({
        url: config.mongoUrl,
        dbName: config.mongoDb,
        alConectar: async (db) => {
            const fallidos = await asegurarIndices(db);
            if (fallidos.length) {
                logger.error('No se pudieron crear algunos índices de MongoDB', {
                    type: 'application', event: 'mongo_index_failed', dependency: 'mongodb', operation: fallidos.join(',')
                });
            }
        }
    });
}

// Elige e instancia el almacén de logs (y, con MongoDB, su conexión e ingestor).
function crearAlmacen(overrides) {
    if (overrides.logStore) {
        return { logStore: overrides.logStore, mongo: overrides.mongoConnection || null, ingestor: overrides.ingestor || null };
    }
    const fuentes = fuentesDesdeEntorno(config.logSources, config.logRoot);
    if (!config.mongoUrl) {
        return { logStore: new FileLogStore({ raiz: config.logRoot, fuentes }), mongo: null, ingestor: null };
    }
    const mongo = overrides.mongoConnection || crearConexionMongo();
    const ingestor = overrides.ingestor || new LogIngestor({
        fuentes,
        directorio: new LogDirectory({ raiz: config.logRoot }),
        repositorio: new IngestRepository({ connection: mongo }),
        logger,
        intervaloMs: config.ingestIntervalMs
    });
    const logStore = new MongoLogStore({
        connection: mongo,
        fuentes,
        estadoFuentes: ingestor,
        maxTimeMS: config.queryTimeoutMs - 1000
    });
    return { logStore, mongo, ingestor };
}

/**
 * @param {{ logStore?, mongoConnection?, ingestor?, sessionChecker? }} [overrides]
 */
function buildContainer(overrides = {}) {
    // ---- infraestructura ----
    const sessionChecker = overrides.sessionChecker || new SessionChecker();
    const auth = createAuthMiddleware({ sessionChecker });
    const { logStore, mongo, ingestor } = crearAlmacen(overrides);

    // ---- servicios de negocio ----
    const logQueryService = new LogQueryService({ logStore, tiempoMaximoMs: config.queryTimeoutMs });

    // ---- sondas de /health/ready ----
    const healthChecks = mongo
        ? { mongodb: { probe: () => mongo.ping(), message: MENSAJE_NO_DISPONIBLE } }
        : {};

    // ---- controladores HTTP ----
    return {
        config,
        logger,
        auth,
        sessionChecker,
        logStore,
        mongo,
        ingestor,
        healthChecks,
        logController: new LogController({ logQueryService })
    };
}

module.exports = { buildContainer };
