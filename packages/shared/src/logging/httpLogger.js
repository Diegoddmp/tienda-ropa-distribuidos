// Middleware Morgan que escribe cada petición HTTP como registro JSON en Winston.
const morgan = require('morgan');
const { routeLabel, isHealthRoute } = require('./routeLabels');

function createHttpLogger(logger) {
    return morgan((tokens, req, res) => {
        const status = tokens.status(req, res);
        const duration = tokens['total-time'](req, res, 3);
        return JSON.stringify({
            method: tokens.method(req, res),
            path: routeLabel(req),
            status: status ? Number(status) : null,
            durationMs: duration ? Number(duration) : null,
            requestId: req.id || undefined
        });
    }, {
        skip(req) {
            const path = routeLabel(req);
            if (isHealthRoute(path)) return process.env.LOG_HTTP_HEALTH !== 'true';
            if (path === '/socket.io/') return process.env.LOG_HTTP_SOCKET !== 'true';
            return false;
        },
        stream: {
            write(line) {
                logger.http('Solicitud HTTP atendida', {
                    type: 'http',
                    event: 'request_completed',
                    ...JSON.parse(line)
                });
            }
        }
    });
}

module.exports = { createHttpLogger };
