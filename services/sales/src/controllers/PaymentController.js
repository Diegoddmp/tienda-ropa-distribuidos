// Adaptador HTTP de pagos simulados y checkout.
const { AppError, errorBody, PERMISOS, tienePermiso } = require('@tienda/shared');

const CLAVE_VALIDA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REFERENCIA_VALIDA = /^SIM-[A-Z0-9-]{6,36}$/;

// Forma pública del pago: sin datos sensibles.
function pagoPublico(fila) {
    return {
        referencia: fila.referencia,
        pedido_id: fila.pedido_id === null ? null : Number(fila.pedido_id),
        estado: fila.estado,
        monto: fila.monto,
        moneda: fila.moneda,
        metodo: fila.metodo,
        marca: fila.marca,
        ultimos4: fila.ultimos4,
        motivo: fila.motivo,
        simulado: true,
        creado_en: fila.creado_en,
        actualizado_en: fila.actualizado_en
    };
}

class PaymentController {
    constructor({ checkoutService, paymentService }) {
        this.checkout = checkoutService;
        this.payments = paymentService;
    }

    tarjetasPrueba = (_req, res) => {
        res.status(200).json(this.payments.infoPublica());
    };

    // Encabezado obligatorio: Idempotency-Key: <uuid> (uno por intento de compra).
    pagar = async (req, res) => {
        res.locals.transaction = 'checkout_payment';
        const clave = req.headers['idempotency-key'];
        if (typeof clave !== 'string' || !CLAVE_VALIDA.test(clave)) {
            throw new AppError(400, 'Falta el encabezado Idempotency-Key o no es un UUID', {
                action: 'Genere un identificador único por intento de compra.'
            });
        }

        const resultado = await this.checkout.pagar({ usuario: req.usuario, clave, body: req.body });
        switch (resultado.tipo) {
        case 'rechazado':
            return this.#responderRechazo(res, resultado.pago);
        case 'repetido':
            return res.status(200).json({
                mensaje: 'Este pago ya fue procesado',
                repetido: true,
                pago: pagoPublico(resultado.pago),
                pedido: resultado.pedido,
                detalles: resultado.detalles
            });
        default:
            return res.status(201).json({
                mensaje: 'Pago aprobado (simulado). Pedido registrado correctamente',
                pago: pagoPublico(resultado.pago),
                pedido: resultado.pedido,
                detalles: resultado.detalles
            });
        }
    };

    listar = async (req, res) => {
        const verTodos = tienePermiso(req.usuario, PERMISOS.PAGOS_VER_TODOS);
        const pagos = await this.payments.listar(req.usuario);
        res.status(200).json(pagos.map((fila) => ({
            ...pagoPublico(fila),
            ...(verTodos ? { usuario_id: Number(fila.usuario_id) } : {})
        })));
    };

    obtener = async (req, res) => {
        const { referencia } = req.params;
        if (!REFERENCIA_VALIDA.test(referencia)) throw new AppError(400, 'Referencia de pago inválida');
        res.status(200).json(pagoPublico(await this.payments.obtener(referencia, req.usuario)));
    };

    // 402 con el formato uniforme de errores más el pago rechazado.
    #responderRechazo(res, pago) {
        res.status(402).json(errorBody(402, {
            message: `Pago rechazado: ${pago.motivo || 'la tarjeta de prueba fue rechazada'}`,
            detail: 'No se creó el pedido ni se descontó stock. Este es un pago simulado.',
            action: 'Intente con otra tarjeta de prueba.',
            pago: pagoPublico(pago)
        }));
    }
}

module.exports = { PaymentController, pagoPublico };
