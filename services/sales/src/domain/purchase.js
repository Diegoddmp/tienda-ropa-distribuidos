// Reglas de una compra: validación del carrito y cálculo del total en el servidor.
const { AppError } = require('@tienda/shared');
const { convertirCentavos, TOTAL_MAXIMO_CENTAVOS } = require('./money');

// Valida nombre e items del cuerpo. Devuelve { nombre, items, ids } con ids ordenados.
function validarCompra(body, usuario) {
    const { items } = body ?? {};
    // El nombre es opcional: si no llega, se usa el del usuario autenticado.
    const nombre = body?.nombre_cliente ?? usuario.nombre;

    if (typeof nombre !== 'string' || !nombre.trim() || [...nombre.trim()].length > 100) {
        throw new AppError(400, 'Nombre del cliente inválido');
    }
    if (!Array.isArray(items) || items.length === 0 || items.length > 25) {
        throw new AppError(400, 'Debe incluir entre 1 y 25 productos');
    }

    const ids = new Set();
    for (const item of items) {
        if (!item ||
            !Number.isInteger(item.variante_id) ||
            item.variante_id <= 0 || item.variante_id > 2147483647 ||
            !Number.isInteger(item.cantidad) ||
            item.cantidad <= 0 ||
            item.cantidad > 1000) {
            throw new AppError(400, 'Datos de productos inválidos');
        }
        if (ids.has(item.variante_id)) {
            throw new AppError(400, 'No repitas una variante en el pedido');
        }
        ids.add(item.variante_id);
    }

    return { nombre: nombre.trim(), items, ids: [...ids].sort((a, b) => a - b) };
}

// Total en centavos con los precios de Catalog. Nunca usa importes del navegador.
function calcularTotal(items, catalogo) {
    let totalCentavos = 0;
    for (const item of items) {
        const variante = catalogo.get(item.variante_id);
        if (!variante || variante.activo === false) {
            throw new AppError(404, 'Uno o más productos no existen');
        }
        totalCentavos += convertirCentavos(variante.precio) * item.cantidad;
    }
    if (totalCentavos > TOTAL_MAXIMO_CENTAVOS) {
        throw new AppError(400, 'El total del pedido es demasiado grande');
    }
    return totalCentavos;
}

// Verifica que el stock bloqueado alcance para cada item. Lanza 409.
function asegurarStock(items, stock, catalogo) {
    for (const item of items) {
        const disponible = stock.get(item.variante_id) ?? 0;
        if (disponible < item.cantidad) {
            const variante = catalogo.get(item.variante_id);
            throw new AppError(
                409,
                `Stock insuficiente para ${variante.nombre}, talla ${variante.talla}`,
                {
                    detail: 'La cantidad solicitada supera el stock disponible.',
                    action: 'Actualice la cantidad e intente nuevamente.',
                    logEvent: 'stock_insufficient'
                }
            );
        }
    }
}

// Un cliente solo puede ver y cancelar sus propios pedidos.
function esDueno(usuario, registro) {
    return registro.usuario_id !== null && registro.usuario_id !== undefined &&
        String(registro.usuario_id) === String(usuario.id);
}

module.exports = { validarCompra, calcularTotal, asegurarStock, esDueno };
