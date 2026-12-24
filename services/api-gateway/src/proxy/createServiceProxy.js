// Proxy inverso hacia un microservicio (patrón Proxy).
// - Reenvía la petición sin consumir el cuerpo ni reescribir la ruta.
// - Limita el tiempo de conexión (4 s) y de respuesta (responseTimeout), salvo el
//   long-polling de Socket.IO, que mantiene la petición abierta a propósito.
// - Nunca reintenta: una compra interrumpida no se envía dos veces.
const { ServerResponse } = require('node:http');
const { createProxyMiddleware } = require('http-proxy-middleware');
const { AppError } = require('@tienda/shared');
const { isSocketPath } = require('../routing/serviceRegistry');

const TIEMPO_CONEXION_MS = 4000;

function limitarTiempoDeConexion(proxyRequest) {
    const socket = proxyRequest.socket;
    if (!socket?.connecting) return;

    const timer = setTimeout(() => proxyRequest.destroy(new AppError(504)), TIEMPO_CONEXION_MS);
    const limpiar = () => {
        clearTimeout(timer);
        socket.off('connect', limpiar);
        proxyRequest.off('close', limpiar);
    };
    socket.once('connect', limpiar);
    proxyRequest.once('close', limpiar);
}

/**
 * @param {{ target: string, upstream: string, responseTimeout: number, agent?, logger, onHttpError }} opciones
 *   onHttpError(error, req, res): responde el error HTTP con CORS y el formato uniforme.
 */
function createServiceProxy({ target, upstream, responseTimeout, agent, logger, onHttpError }) {
    return createProxyMiddleware({
        target,
        agent: agent ?? false,
        upgradeTimeout: TIEMPO_CONEXION_MS,
        on: {
            proxyReq(proxyRequest, req) {
                proxyRequest.setHeader('X-Tienda-Client-IP', req.socket.remoteAddress || 'unknown');
                limitarTiempoDeConexion(proxyRequest);
                if (!isSocketPath(req.path)) {
                    proxyRequest.setTimeout(responseTimeout, () => proxyRequest.destroy(new AppError(504)));
                }
            },
            error(error, req, res) {
                const status = error.status === 504 || error.code === 'ETIMEDOUT' ? 504 : 502;
                if (!(res instanceof ServerResponse)) {
                    // Falló un upgrade WebSocket: no hay respuesta HTTP que enviar.
                    logger.error('Falló la conexión WebSocket al servicio', {
                        type: 'error', event: status === 504 ? 'upstream_timeout' : 'upstream_unavailable',
                        upstream, path: '/socket.io/'
                    });
                    return;
                }
                res.locals.upstream = upstream;
                onHttpError(new AppError(status), req, res);
            }
        }
    });
}

module.exports = { createServiceProxy };
