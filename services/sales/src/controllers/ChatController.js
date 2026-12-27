// Adaptador HTTP de los mensajes con la tienda.
const { AppError, idBigintValido } = require('@tienda/shared');

// Sin :cliente en la ruta = la conversación propia (cliente).
function leerCliente({ params: { cliente } }) {
    if (cliente === undefined) return undefined;
    if (!idBigintValido(cliente)) throw new AppError(400, 'ID de cliente inválido');
    return cliente;
}

class ChatController {
    constructor({ chatService }) {
        this.service = chatService;
    }

    mensajes = async (req, res) => {
        res.status(200).json(await this.service.mensajes(req.usuario, leerCliente(req)));
    };

    conversaciones = async (_req, res) => {
        res.status(200).json(await this.service.conversaciones());
    };

    enviar = async (req, res) => {
        const texto = typeof req.body?.texto === 'string' ? req.body.texto.trim() : '';
        if (!texto || [...texto].length > 500) throw new AppError(400, 'Escriba un mensaje de hasta 500 caracteres');
        res.status(201).json(await this.service.enviar({ texto, usuario: req.usuario, clienteId: leerCliente(req) }));
    };

    marcarLeidos = async (req, res) => {
        const hastaId = String(req.body?.hasta_id ?? '');
        if (!idBigintValido(hastaId)) throw new AppError(400, 'Mensaje inválido');
        await this.service.marcarLeidos({ hastaId, usuario: req.usuario, clienteId: leerCliente(req) });
        res.status(204).end();
    };
}

module.exports = { ChatController };
