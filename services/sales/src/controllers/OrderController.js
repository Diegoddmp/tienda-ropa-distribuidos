// Adaptador HTTP de pedidos.
const { AppError, idBigintValido } = require('@tienda/shared');
const { OrderStatus } = require('../domain/OrderStatus');

class OrderController {
    constructor({ orderService }) {
        this.service = orderService;
    }

    // GET /api/pedidos                 -> los que el usuario puede ver
    // GET /api/pedidos?alcance=propios -> solo los suyos, sea cual sea su rol
    listar = async (req, res) => {
        const { alcance } = req.query;
        if (alcance !== undefined && alcance !== 'propios') throw new AppError(400, 'Alcance no permitido');
        res.status(200).json(await this.service.listar(req.usuario, { soloPropios: alcance === 'propios' }));
    };

    obtener = async (req, res) => {
        const { id } = req.params;
        if (!idBigintValido(id)) throw new AppError(400, 'ID inválido');
        res.status(200).json(await this.service.obtener(id, req.usuario));
    };

    // POST heredado: los pedidos nuevos solo se registran desde el checkout.
    crearHeredado = (_req, res) => {
        res.setHeader('Allow', 'GET');
        throw new AppError(405, 'Los pedidos nuevos requieren pasar por el checkout', {
            action: 'Use POST /api/pagos/checkout.'
        });
    };

    cambiarEstado = async (req, res) => {
        res.locals.transaction = 'update_order_status';
        const { id } = req.params;
        const { estado, observacion } = req.body ?? {};

        if (!idBigintValido(id)) throw new AppError(400, 'ID de pedido inválido');
        if (!OrderStatus.esValido(estado)) throw new AppError(400, 'Estado no permitido');
        if (observacion !== undefined && (typeof observacion !== 'string' || [...observacion].length > 500)) {
            throw new AppError(400, 'La observación admite hasta 500 caracteres');
        }

        const { pedido, devoluciones, pago } = await this.service.cambiarEstado({ id, estado, observacion, usuario: req.usuario });
        res.status(200).json({
            mensaje: estado === OrderStatus.CANCELADO
                ? (pago
                    ? 'Pedido cancelado, stock devuelto y pago reembolsado (simulado)'
                    : 'Pedido cancelado y stock devuelto correctamente')
                : 'Estado actualizado correctamente',
            pedido,
            devoluciones,
            pago
        });
    };
}

module.exports = { OrderController };
