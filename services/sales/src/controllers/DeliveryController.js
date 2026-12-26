// Adaptador HTTP de la entrega y el chat de un pedido.
const { AppError, idBigintValido } = require('@tienda/shared');
const { leerPunto, leerDireccion, leerReferencia } = require('../domain/delivery/envio');

function leerId({ params: { id } }) {
    if (!idBigintValido(id)) throw new AppError(400, 'ID de pedido inválido');
    return id;
}

class DeliveryController {
    constructor({ deliveryService }) {
        this.service = deliveryService;
    }

    datosParaPagar = async (req, res) => {
        res.status(200).json(await this.service.datosParaPagar(req.usuario));
    };

    obtener = async (req, res) => {
        res.status(200).json(await this.service.obtener(leerId(req), req.usuario));
    };

    cotizar = async (req, res) => {
        res.status(200).json(await this.service.cotizar(leerId(req), leerPunto(req.query), req.usuario));
    };

    cambiarDestino = async (req, res) => {
        res.status(200).json(await this.service.cambiarDestino({
            pedidoId: leerId(req), destino: leerPunto(req.body ?? {}),
            direccion: leerDireccion(req.body?.direccion), referencia: leerReferencia(req.body?.referencia), usuario: req.usuario
        }));
    };

    mensajes = async (req, res) => {
        res.status(200).json(await this.service.mensajes(leerId(req), req.usuario));
    };

    conversaciones = async (_req, res) => {
        res.status(200).json(await this.service.conversaciones());
    };

    marcarLeidos = async (req, res) => {
        const hastaId = String(req.body?.hasta_id ?? '');
        if (!idBigintValido(hastaId)) throw new AppError(400, 'Mensaje inválido');
        await this.service.marcarLeidos({ pedidoId: leerId(req), hastaId, usuario: req.usuario });
        res.status(204).end();
    };

    enviarMensaje = async (req, res) => {
        const aviso = 'Escriba un mensaje de hasta 500 caracteres';
        const texto = typeof req.body?.texto === 'string' ? req.body.texto.trim() : '';
        if (!texto || [...texto].length > 500) throw new AppError(400, aviso);
        res.status(201).json(await this.service.enviarMensaje({ pedidoId: leerId(req), texto, usuario: req.usuario }));
    };
}

module.exports = { DeliveryController };
