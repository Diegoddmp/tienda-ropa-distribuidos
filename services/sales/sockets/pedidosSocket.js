const { logger } = require('../lib/logger');

// Configurar las conexiones de Socket.IO
function configurarPedidosSocket(io) {

    // Detectar cuando un cliente se conecta
    io.on('connection', (socket) => {

        logger.debug('Cliente Socket.IO conectado', { type: 'application', event: 'socket_connected' });

        // Detectar cuando un cliente se desconecta
        socket.on('disconnect', () => {
            logger.debug('Cliente Socket.IO desconectado', { type: 'application', event: 'socket_disconnected' });
        });

    });

}

// Exportar la función
module.exports = configurarPedidosSocket;
