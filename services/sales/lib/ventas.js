// Lógica de compra compartida por POST /api/pedidos y POST /api/pagos/checkout.
// Todo lo que toca stock se ejecuta dentro de la transacción que recibe (cliente ya en BEGIN).
const { AppError } = require('./http-errors');

// Convertir un precio NUMERIC de PostgreSQL a centavos (sin errores de coma flotante).
function convertirCentavos(precio) {
    const partes = String(precio).split('.');
    const entero = partes[0];
    const decimal = (partes[1] || '').padEnd(2, '0').slice(0, 2);
    return Number(entero) * 100 + Number(decimal);
}

function centavosATexto(centavos) {
    return (centavos / 100).toFixed(2);
}

// Valida nombre e items del cuerpo. Devuelve { nombre, items, ids }.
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

// Calcula el total en el servidor con los precios de Catalog. Nunca usa importes del navegador.
function calcularTotal(items, catalogo) {
    let totalCentavos = 0;
    for (const item of items) {
        const variante = catalogo.get(item.variante_id);
        if (!variante || variante.activo === false) {
            throw new AppError(404, 'Uno o más productos no existen');
        }
        totalCentavos += convertirCentavos(variante.precio) * item.cantidad;
    }
    // Capacidad del NUMERIC(10,2)
    if (totalCentavos > 9999999999) {
        throw new AppError(400, 'El total del pedido es demasiado grande');
    }
    return totalCentavos;
}

// Bloquea el inventario de las variantes (FOR UPDATE, en orden de id para evitar interbloqueos)
// y verifica que alcance. Devuelve un Map variante_id → stock actual.
async function bloquearYVerificarStock(cliente, items, ids, catalogo, res) {
    const inventario = await cliente.query(
        `SELECT variante_id, stock
         FROM inventario
         WHERE variante_id = ANY($1::integer[])
         ORDER BY variante_id
         FOR UPDATE`,
        [ids]
    );
    const stock = new Map(inventario.rows.map((fila) => [fila.variante_id, fila.stock]));

    for (const item of items) {
        const disponible = stock.get(item.variante_id) ?? 0;
        if (disponible < item.cantidad) {
            const variante = catalogo.get(item.variante_id);
            if (res) res.locals.logEvent = 'stock_insufficient';
            throw new AppError(
                409,
                `Stock insuficiente para ${variante.nombre}, talla ${variante.talla}`,
                { detail: 'La cantidad solicitada supera el stock disponible.', action: 'Actualice la cantidad e intente nuevamente.' }
            );
        }
    }
    return stock;
}

// Inserta pedido, detalle, descuento de stock y movimientos. El llamador hace COMMIT.
async function registrarPedido(cliente, { usuario, nombre, items, catalogo, stock, totalCentavos }) {
    const resultadoPedido = await cliente.query(
        `INSERT INTO pedidos (nombre_cliente, total, estado, usuario_id)
         VALUES ($1, $2, 'pendiente', $3)
         RETURNING *`,
        [nombre, centavosATexto(totalCentavos), usuario.id]
    );
    const pedido = resultadoPedido.rows[0];
    const detalles = [];

    for (const item of items) {
        const variante = catalogo.get(item.variante_id);
        const stockAnterior = stock.get(item.variante_id);
        const stockNuevo = stockAnterior - item.cantidad;

        await cliente.query(
            'UPDATE inventario SET stock = $1, actualizado_en = NOW() WHERE variante_id = $2',
            [stockNuevo, item.variante_id]
        );

        const detalle = await cliente.query(
            `INSERT INTO detalle_pedido
             (pedido_id, variante_id, cantidad, precio_unitario, nombre_producto, talla, color)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING *`,
            [pedido.id, item.variante_id, item.cantidad, variante.precio, variante.nombre, variante.talla, variante.color]
        );
        detalles.push(detalle.rows[0]);

        await cliente.query(
            `INSERT INTO movimientos_inventario
             (variante_id, pedido_id, tipo, cantidad_delta, stock_anterior, stock_nuevo, motivo, usuario_id)
             VALUES ($1, $2, 'SALIDA', $3, $4, $5, $6, $7)`,
            [item.variante_id, pedido.id, -item.cantidad, stockAnterior, stockNuevo, 'Venta de producto', usuario.id]
        );
    }

    return { pedido, detalles };
}

module.exports = {
    convertirCentavos,
    centavosATexto,
    validarCompra,
    calcularTotal,
    bloquearYVerificarStock,
    registrarPedido
};
