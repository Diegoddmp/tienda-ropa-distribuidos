// Mensajes entre cada cliente y la tienda, a cualquier hora y sin depender de un pedido.
// Nadie responde de forma automática: escribe una persona de la tienda cuando la lee.
const { AppError, PERMISOS, tienePermiso } = require('@tienda/shared');
const { avisoDeMensajeCliente, avisoDeMensajeTienda } = require('../domain/avisos');

const MENSAJES_VISIBLES = 100;
const CONVERSACIONES_VISIBLES = 100;

class ChatService {
    constructor({ chatRepository, noticeRepository, transactions, notifier, logger }) {
        this.chats = chatRepository;
        this.notices = noticeRepository;
        this.transactions = transactions;
        this.notifier = notifier;
        this.logger = logger;
    }

    /**
     * De quién es la conversación y quién escribe: el cliente siempre la suya; la tienda (con permiso
     * pedidos:despachar) la del cliente que elige.
     */
    #participante(usuario, clienteId) {
        if (clienteId === undefined) return { clienteId: usuario.id, autor: 'cliente' };
        if (!tienePermiso(usuario, PERMISOS.PEDIDOS_DESPACHAR)) throw new AppError(403, 'No tiene permiso para leer conversaciones de otros clientes');
        if (String(clienteId) === String(usuario.id)) throw new AppError(400, 'Elija la conversación de un cliente');
        return { clienteId, autor: 'tienda' };
    }

    async mensajes(usuario, clienteId) {
        return this.chats.mensajes(this.#participante(usuario, clienteId).clienteId, MENSAJES_VISIBLES);
    }

    conversaciones() {
        return this.chats.conversaciones(CONVERSACIONES_VISIBLES);
    }

    async enviar({ texto, usuario, clienteId: elegido }) {
        const { clienteId, autor } = this.#participante(usuario, elegido);
        const { mensaje, avisos } = await this.transactions.run('send_message', async (db) => {
            const mensaje = await this.chats.crear({ usuarioId: clienteId, autor, texto, nombreCliente: autor === 'cliente' ? usuario.nombre ?? null : null }, db);
            const aviso = autor === 'cliente' ? avisoDeMensajeCliente({ id: clienteId, nombre: usuario.nombre }, texto) : avisoDeMensajeTienda(clienteId);
            return { mensaje, avisos: await this.notices.crearVarios([aviso], db) };
        });

        // El texto de los mensajes no se escribe en los logs.
        this.logger.info('Mensaje enviado', { type: 'business', event: 'chat_message_sent', author: autor, status: 201 });
        this.notifier.mensajesCreados(clienteId, [mensaje]);
        this.notifier.avisosCreados(avisos);
        return [mensaje];
    }

    // Quien mira la conversación leyó lo que escribió el otro; sus avisos de mensajes también quedan leídos.
    async marcarLeidos({ hastaId, usuario, clienteId: elegido }) {
        const { clienteId, autor } = this.#participante(usuario, elegido);
        const deQuien = autor === 'cliente' ? 'tienda' : 'cliente';
        const leidos = await this.transactions.run('read_messages', async (db) => {
            await this.notices.marcarChatLeido({ clienteId, usuarioId: autor === 'cliente' ? usuario.id : null }, db);
            return this.chats.marcarLeidos({ usuarioId: clienteId, autor: deQuien, hastaId }, db);
        });
        if (leidos) this.notifier.mensajesLeidos(clienteId, { autor: deQuien, hastaId });
    }
}

module.exports = { ChatService };
