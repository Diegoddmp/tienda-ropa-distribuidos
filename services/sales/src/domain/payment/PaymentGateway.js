// Contrato de una pasarela de pago (patrón Strategy).
// CheckoutService solo conoce esta interfaz; la implementación concreta se elige en
// container.js. Hoy es SimulatedCardGateway; una pasarela real implementaría lo mismo
// sin tocar el checkout (principio abierto/cerrado e inversión de dependencias).
//
// autorizar(datosTarjeta) debe:
//   - lanzar AppError(400) si los datos no son válidos, y
//   - devolver { aprobado: boolean, metodo, marca, ultimos4, motivo }.
class PaymentGateway {
    // eslint-disable-next-line no-unused-vars
    autorizar(datosTarjeta) {
        throw new Error('PaymentGateway.autorizar() no está implementado');
    }

    // Información pública para el checkout (por ejemplo, tarjetas de prueba).
    infoPublica() {
        return {};
    }
}

module.exports = { PaymentGateway };
