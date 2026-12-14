const { logger } = require('../lib/logger');
const { verificarToken, esAdministrador } = require('../lib/auth');

const SALA_ADMINS = 'admins';
const salaUsuario = (id) => `usuario:${id}`;

// Configurar las conexiones de Socket.IO
// - Sin token: conexión anónima. Solo recibe 'inventory:update' (el catálogo lo necesita).
// - Con token válido: entra a la sala de su usuario y, si es administrador, a 'admins'.
// - Con token inválido o expirado: se rechaza la conexión.
function configurarPedidosSocket(io) {

    // Autorización en el handshake: el cliente envía io(url, { auth: { token } })
    io.use((socket, next) => {
        const token = socket.handshake.auth?.token;
        if (!token) return next();
        try {
            socket.data.usuario = verificarToken(token);
            next();
        } catch {
            logger.warn('Conexión Socket.IO rechazada', { type: 'security', event: 'socket_unauthorized' });
            const error = new Error('No autorizado');
            error.data = { status: 401, message: 'La sesión no es válida o expiró' };
            next(error);
        }
    });

    // Detectar cuando un cliente se conecta
    io.on('connection', (socket) => {
        const usuario = socket.data.usuario;
        if (usuario) {
            socket.join(salaUsuario(usuario.id));
            if (esAdministrador(usuario)) socket.join(SALA_ADMINS);
        }

        logger.debug('Cliente Socket.IO conectado', {
            type: 'application', event: 'socket_connected', authenticated: Boolean(usuario)
        });

        // Detectar cuando un cliente se desconecta
        socket.on('disconnect', () => {
            logger.debug('Cliente Socket.IO desconectado', { type: 'application', event: 'socket_disconnected' });
        });

    });

}

// Envía un evento de pedido solo a los administradores y al dueño del pedido.
// Un mismo socket en ambas salas recibe el evento una sola vez.
function notificarPedido(io, evento, pedido, datos) {
    let destino = io.to(SALA_ADMINS);
    if (pedido.usuario_id !== null && pedido.usuario_id !== undefined) {
        destino = destino.to(salaUsuario(pedido.usuario_id));
    }
    destino.emit(evento, datos);
}

// Exportar la función
module.exports = configurarPedidosSocket;
module.exports.notificarPedido = notificarPedido;
module.exports.SALA_ADMINS = SALA_ADMINS;
module.exports.salaUsuario = salaUsuario;
