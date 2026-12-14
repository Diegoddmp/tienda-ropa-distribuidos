// Servicio interno de observabilidad: lee los logs JSON de Gateway, Auth, Catalog y Sales
// (volúmenes montados en solo lectura) y los expone a administradores vía Gateway en /api/logs.
// No usa el socket de Docker ni plataformas externas (Grafana, Loki, Prometheus).
const { createServer } = require('node:http');
const express = require('express');
const cors = require('cors');
const { AppError, notFound, errorHandler } = require('./lib/http-errors');
const { logger } = require('./lib/logger');
const { httpLogger } = require('./lib/http-logger');
const { requestIdMiddleware } = require('./lib/request-context');
const { soloAdministrador } = require('./lib/auth');
const { LectorLogs, fuentesDesdeEntorno } = require('./lib/lector');
const { leerFiltros, paginar, resumir } = require('./lib/consultas');

// Tiempo máximo de una consulta: evita que una lectura grande bloquee el servicio.
const TIEMPO_MAXIMO_MS = 8000;

function conLimiteDeTiempo(promesa) {
    let temporizador;
    const limite = new Promise((_, rechazar) => {
        temporizador = setTimeout(() => rechazar(new AppError(504, 'La consulta de logs tardó demasiado', {
            action: 'Reduzca el rango de fechas o agregue filtros.'
        })), TIEMPO_MAXIMO_MS);
    });
    return Promise.race([promesa, limite]).finally(() => clearTimeout(temporizador));
}

function createObservabilityServer({ lector }) {
    const app = express();
    app.use(requestIdMiddleware());
    app.use(httpLogger);
    app.use(cors({ origin: ['http://localhost:5173', 'http://localhost:5174'], exposedHeaders: ['X-Request-ID'] }));
    const servicios = lector.fuentes.map((f) => f.servicio);

    app.get('/health', (_req, res) => res.json({ status: 'ok' }));
    app.get('/health/ready', (_req, res) => res.json({ status: 'ready', fuentes: servicios }));

    // GET /api/logs?desde&hasta&servicio&nivel&tipo&evento&requestId&q&pagina&limite
    app.get('/api/logs', ...soloAdministrador, async (req, res) => {
        const filtros = leerFiltros(req.query, servicios);
        const { registros, fuentes } = await conLimiteDeTiempo(lector.leer(filtros));
        res.json({ ...paginar(registros, filtros), fuentes, servicios });
    });

    // GET /api/logs/resumen?desde&hasta&servicio&requestId&q
    app.get('/api/logs/resumen', ...soloAdministrador, async (req, res) => {
        const filtros = leerFiltros(req.query, servicios);
        const { registros, fuentes } = await conLimiteDeTiempo(lector.leer(filtros));
        res.json(resumir(registros, filtros, fuentes));
    });

    app.use(notFound);
    app.use(errorHandler);
    return createServer(app);
}

if (require.main === module) {
    require('./lib/auth').secretoJwt();
    const raiz = process.env.LOG_ROOT || '/logs';
    const fuentes = fuentesDesdeEntorno(
        process.env.LOG_SOURCES ||
        `api-gateway=${raiz}/gateway/api-gateway,auth=${raiz}/auth/auth,catalog=${raiz}/catalog/catalog,sales=${raiz}/sales/sales`,
        raiz
    );
    const port = Number(process.env.OBSERVABILITY_PORT || 3004);
    const host = process.env.OBSERVABILITY_HOST || '127.0.0.1';
    createObservabilityServer({ lector: new LectorLogs({ raiz, fuentes }) }).listen(port, host, () => {
        logger.info('Servicio iniciado', { type: 'application', event: 'service_started', port });
    });
}

module.exports = { createObservabilityServer };
