// Adaptador HTTP de la entrega de un pedido.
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

    // Estimado del punto marcado en el pago: el mismo camino más corto (Dijkstra) que usará el repartidor.
    estimar = async (req, res) => {
        res.status(200).json(this.service.estimar(leerPunto(req.query)));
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

}

module.exports = { DeliveryController };
