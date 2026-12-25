// Máquina de estados del ciclo de vida (entrega) de un pedido (patrón State simplificado).
// 'entregado' y 'cancelado' son estados finales. El estado del PAGO es independiente.
const { AppError } = require('@tienda/shared');

const TRANSICIONES = Object.freeze({
    pendiente: ['preparando', 'cancelado'],
    preparando: ['enviado', 'cancelado'],
    enviado: ['entregado'],
    entregado: [],
    cancelado: []
});
const ESTADOS = Object.freeze(Object.keys(TRANSICIONES));

const OrderStatus = Object.freeze({
    TRANSICIONES,
    ESTADOS,
    PENDIENTE: 'pendiente',
    ENVIADO: 'enviado',
    ENTREGADO: 'entregado',
    CANCELADO: 'cancelado',

    esValido(estado) {
        return ESTADOS.includes(estado);
    },

    esFinal(estado) {
        return TRANSICIONES[estado]?.length === 0;
    },

    puedePasar(desde, hacia) {
        return Boolean(TRANSICIONES[desde]?.includes(hacia));
    },

    // Lanza 409 si la transición no está permitida.
    asegurarTransicion(desde, hacia) {
        if (this.puedePasar(desde, hacia)) return;
        const siguientes = TRANSICIONES[desde] || [];
        throw new AppError(409, `No se puede pasar de '${desde}' a '${hacia}'`, {
            detail: siguientes.length
                ? `Desde '${desde}' solo se permite: ${siguientes.join(', ')}.`
                : `'${desde}' es un estado final.`,
            action: 'Actualice la lista de pedidos e intente nuevamente.',
            logEvent: 'invalid_status_transition'
        });
    }
});

module.exports = { OrderStatus, TRANSICIONES };
