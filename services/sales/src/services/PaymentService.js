// Consultas de pagos: el cliente ve los suyos; el administrador, todos.
const { AppError, esAdministrador } = require('@tienda/shared');
const { esDueno } = require('../domain/purchase');

class PaymentService {
    constructor({ paymentRepository, paymentGateway }) {
        this.payments = paymentRepository;
        this.gateway = paymentGateway;
    }

    infoPublica() {
        return this.gateway.infoPublica();
    }

    listar(usuario) {
        return this.payments.listar({ usuarioId: esAdministrador(usuario) ? null : usuario.id });
    }

    async obtener(referencia, usuario) {
        const pago = await this.payments.buscarPorReferencia(referencia);
        if (!pago) throw new AppError(404, 'Pago no encontrado');
        if (!esAdministrador(usuario) && !esDueno(usuario, pago)) {
            throw new AppError(403, 'No puede consultar pagos de otros clientes');
        }
        return pago;
    }
}

module.exports = { PaymentService };
