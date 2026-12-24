// API Gateway: único punto de entrada público (patrón API Gateway).
// Arma el servidor a partir del registro de servicios; no contiene lógica de negocio.
const { createServer } = require('node:http');
const express = require('express');
const { AppError, notFound, createErrorHandler, createHttpLogger, requestIdMiddleware, createAvailabilityLogger } = require('@tienda/shared');
const { config } = require('./config/env');
const { logger } = require('./config/logger');
const { buildServiceRegistry, resolveService, isSocketPath } = require('./routing/serviceRegistry');
const { createServiceProxy } = require('./proxy/createServiceProxy');
const { createDockerDnsAgent } = require('./proxy/dockerDnsAgent');
const { checkDestination } = require('./health/checkDestination');
const { createCors } = require('./middleware/cors');

/**
 * Solo publica las rutas de la tienda. Los logs NO pasan por aquí: se consultan en la
 * consola de administración (admin-console), que tiene su propio punto de entrada.
 * @param {{ authUrl, catalogUrl, salesUrl, realtimeUrl?, responseTimeout?, dockerDns?, origins? }} opciones
 */
function createGateway({
    authUrl, catalogUrl, salesUrl, realtimeUrl,
    responseTimeout = 15000,
    dockerDns = config.dockerDns,
    origins = config.frontendOrigins
}) {
    const app = express();
    const server = createServer(app);
    const cors = createCors(origins);
    const errorHandler = createErrorHandler({ logger, logUpstreamOnHealth: true });
    const handleGatewayError = (error, req, res, next) => {
        if (!res.headersSent && !res.destroyed) cors.allowFrontendOrigin(req, res);
        errorHandler(error, req, res, next);
    };
    const logAvailability = createAvailabilityLogger(logger);
    const agent = dockerDns ? createDockerDnsAgent() : undefined;

    // Un proxy por servicio registrado.
    const servicios = buildServiceRegistry({ authUrl, catalogUrl, salesUrl, realtimeUrl }).map((servicio) => {
        const health = new URL('/health/ready', servicio.url);
        return {
            ...servicio,
            health,
            proxy: createServiceProxy({
                target: health.origin, upstream: servicio.name, responseTimeout, agent, logger,
                onHttpError: handleGatewayError
            })
        };
    });

    // Cada petición externa recibe un Request ID nuevo (no se confía en el del navegador).
    app.use(requestIdMiddleware({ confiarEntrante: false }));
    app.use(createHttpLogger(logger));

    app.get('/', (req, res) => {
        cors.allowFrontendOrigin(req, res);
        res.json({ mensaje: 'API de Tienda Virtual funcionando' });
    });
    app.options('/', cors.preflight);

    app.get('/health', (_req, res) => {
        res.json({ status: 'ok' });
    });

    // Listo solo si todos los servicios obligatorios están listos.
    app.get('/health/ready', async (_req, res) => {
        const obligatorios = servicios.filter((s) => s.required);
        const estados = await Promise.all(obligatorios.map((s) => checkDestination(s.health, agent)));
        const services = Object.fromEntries(obligatorios.map((s, i) => [s.name, estados[i]]));
        for (const [dependency, status] of Object.entries(services)) {
            logAvailability(dependency, status === 'ready');
        }
        if (estados.some((estado) => estado !== 'ready')) {
            throw new AppError(503, 'Uno o más servicios no están disponibles', { services });
        }
        res.json({ status: 'ready', services });
    });

    // Elegir el destino sin desmontar prefijos ni consumir el cuerpo de la petición.
    app.use((req, res, next) => {
        const servicio = resolveService(servicios, req.path);
        if (servicio) return servicio.proxy(req, res, next);
        next();
    });
    app.use(notFound);
    app.use(handleGatewayError);

    // Registrar el upgrade desde el arranque permite conexiones WebSocket directas.
    const tiempoReal = servicios.find((s) => s.websocket);
    server.on('upgrade', (req, socket, head) => {
        const [path] = req.url.split('?');
        if (tiempoReal && isSocketPath(path)) {
            tiempoReal.proxy.upgrade(req, socket, head);
            return;
        }
        socket.destroy();
    });

    return server;
}

module.exports = { createGateway };
