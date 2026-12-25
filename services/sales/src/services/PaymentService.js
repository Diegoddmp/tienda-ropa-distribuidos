// Consultas de pagos: el cliente ve los suyos; quien tiene pagos:ver-todos, todos.
const { AppError, PERMISOS, tienePermiso } = require('@tienda/shared');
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
        return this.payments.listar({ usuarioId: tienePermiso(usuario, PERMISOS.PAGOS_VER_TODOS) ? null : usuario.id });
    }

    async obtener(referencia, usuario) {
        const pago = await this.payments.buscarPorReferencia(referencia);
        if (!pago) throw new AppError(404, 'Pago no encontrado');
        if (!tienePermiso(usuario, PERMISOS.PAGOS_VER_TODOS) && !esDueno(usuario, pago)) {
            throw new AppError(403, 'No puede consultar pagos de otros clientes');
        }
        return pago;
    }
}

module.exports = { PaymentService };
