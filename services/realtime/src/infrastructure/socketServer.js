// Conexiones Socket.IO del servicio Realtime (antes vivían dentro de Sales).
// - Sin token: conexión anónima. Solo recibe 'inventory:update' (el catálogo lo necesita).
// - Con token válido: entra a la sala de su usuario y, con permiso pedidos:ver-todos, a 'admins'.
// - Con token inválido o expirado: se rechaza la conexión.
const { Server } = require('socket.io');
const { verificarToken, PERMISOS, tienePermiso, SALA_ADMINS, salaUsuario } = require('@tienda/shared');

const INTERVALO_COMPROBACION_MS = 15_000;

/**
 * @param {{ httpServer, corsOrigins: string[], sessionChecker, logger, httpLogger }} deps
 */
function createSocketServer({ httpServer, corsOrigins, sessionChecker, logger, httpLogger }) {
    const io = new Server(httpServer, { cors: { origin: corsOrigins, methods: ['GET', 'POST'] } });

    // Registra en el log HTTP solo las peticiones de long-polling.
    io.engine.use((req, res, next) => {
        if (req._query?.transport !== 'polling') return next();
        return httpLogger(req, res, next);
    });

    // Autorización en el handshake: el cliente envía io(url, { auth: { token } }).
    io.use(async (socket, next) => {
        const token = socket.handshake.auth?.token;
        if (!token) return next();
        try {
            socket.data.usuario = verificarToken(token);
            await sessionChecker.comprobar(token, socket.data.usuario);
            next();
        } catch {
            logger.warn('Conexión Socket.IO rechazada', { type: 'security', event: 'socket_unauthorized' });
            const error = new Error('No autorizado');
            error.data = { status: 401, message: 'La sesión no es válida o expiró' };
            next(error);
        }
    });

    io.on('connection', (socket) => {
        const usuario = socket.data.usuario;
        if (usuario) {
            vigilarSesion(socket, usuario, sessionChecker);
            socket.join(salaUsuario(usuario.id));
            if (tienePermiso(usuario, PERMISOS.PEDIDOS_VER_TODOS)) socket.join(SALA_ADMINS);
        }

        logger.debug('Cliente Socket.IO conectado', {
            type: 'application', event: 'socket_connected', authenticated: Boolean(usuario)
        });
        socket.on('disconnect', () => {
            logger.debug('Cliente Socket.IO desconectado', { type: 'application', event: 'socket_disconnected' });
        });
    });

    return io;
}

// Desconecta el socket cuando el token expira o Auth revoca la sesión.
function vigilarSesion(socket, usuario, sessionChecker) {
    const expirar = () => socket.disconnect(true);
    const expiracion = setTimeout(expirar, Math.min(2_147_000_000, Math.max(0, usuario.exp * 1000 - Date.now())));
    expiracion.unref();

    const comprobar = sessionChecker.habilitado ? setInterval(async () => {
        try {
            await sessionChecker.comprobar(socket.handshake.auth.token, usuario);
        } catch (error) {
            if (error.status === 401) expirar();
        }
    }, INTERVALO_COMPROBACION_MS) : undefined;
    comprobar?.unref?.();

    socket.once('disconnect', () => {
        clearTimeout(expiracion);
        clearInterval(comprobar);
    });
}

module.exports = { createSocketServer };
