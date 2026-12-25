// Permiso que exige pasar un pedido a cada estado. Separado de OrderStatus: la máquina de
// estados dice QUÉ transición existe; esta tabla, QUIÉN puede hacerla.
const { AppError, PERMISOS } = require('@tienda/shared');
const { OrderStatus } = require('./OrderStatus');

const PERMISO_POR_ESTADO = Object.freeze({
    // Ninguna transición vuelve a 'pendiente': con permiso, OrderStatus responde 409.
    pendiente: PERMISOS.PEDIDOS_DESPACHAR,
    preparando: PERMISOS.PEDIDOS_DESPACHAR,
    enviado: PERMISOS.PEDIDOS_DESPACHAR,
    entregado: PERMISOS.PEDIDOS_ENTREGAR,
    cancelado: PERMISOS.PEDIDOS_CANCELAR
});

// Un estado sin entrada devuelve undefined y tienePermiso lo niega.
const permisoParaEstado = (estado) => PERMISO_POR_ESTADO[estado];

// Lo que el dueño puede hacer con SU pedido sin ningún permiso: cancelarlo mientras está
// pendiente y confirmar que lo recibió cuando ya fue enviado.
const ACCIONES_DEL_DUENO = Object.freeze({
    cancelado: { desde: OrderStatus.PENDIENTE, mensaje: 'Solo puede cancelar pedidos pendientes' },
    entregado: { desde: OrderStatus.ENVIADO, mensaje: 'Solo puede confirmar la entrega de un pedido enviado' }
});

const esAccionDelDueno = (estado) => Object.hasOwn(ACCIONES_DEL_DUENO, estado);

function asegurarAccionDelDueno(estadoActual, estadoNuevo) {
    const { desde, mensaje } = ACCIONES_DEL_DUENO[estadoNuevo];
    if (estadoActual !== desde) {
        throw new AppError(409, mensaje, { action: 'Contacte a la tienda para gestionar este pedido.' });
    }
}

module.exports = { permisoParaEstado, esAccionDelDueno, asegurarAccionDelDueno };
