
const express = require('express');
const router = express.Router();

const { pool } = require('../config/db');

const { AppError } = require('../lib/http-errors');
const { rollback } = require('../lib/rollback');
const { logger } = require('../lib/logger');
const { idPedidoValido } = require('../lib/validation');
const { requerirAutenticacion, esAdministrador } = require('../lib/auth');
const { notificarPedido } = require('../sockets/pedidosSocket');

// Transiciones permitidas del ciclo de vida de un pedido.
// 'entregado' y 'cancelado' son estados finales: no se puede salir de ellos.
const TRANSICIONES = Object.freeze({
    pendiente: ['preparando', 'cancelado'],
    preparando: ['enviado', 'cancelado'],
    enviado: ['entregado'],
    entregado: [],
    cancelado: []
});
const ESTADOS = Object.keys(TRANSICIONES);

// Un cliente solo puede ver y cancelar sus propios pedidos.
function esDueno(usuario, pedido) {
    return pedido.usuario_id !== null && String(pedido.usuario_id) === String(usuario.id);
}

// Convertir un precio NUMERIC de PostgreSQL a centavos
function convertirCentavos(precio) {
    const partes = String(precio).split('.');
    const entero = partes[0];
    const decimal = (partes[1] || '').padEnd(2, '0');

    return Number(entero) * 100 + Number(decimal);
}

// ============================================
// GET: LISTAR TODOS LOS PEDIDOS
// ============================================
router.get('/', requerirAutenticacion, async (req, res) => {
    // El administrador ve todos los pedidos; el cliente, solo los suyos.
    const admin = esAdministrador(req.usuario);
    const resultado = await pool.query(`
        SELECT
            id,
            usuario_id,
            nombre_cliente,
            total,
            estado,
            fecha_pedido
        FROM pedidos
        ${admin ? '' : 'WHERE usuario_id = $1'}
        ORDER BY id DESC
    `, admin ? [] : [req.usuario.id]);

    res.status(200).json(resultado.rows);
});

// ============================================
// GET: CONSULTAR PEDIDO POR ID
// ============================================
router.get('/:id', requerirAutenticacion, async (req, res) => {
    const { id } = req.params;

    if (!idPedidoValido(id)) {
        throw new AppError(400, 'ID inválido');
    }

    const pedido = await pool.query(
        'SELECT * FROM pedidos WHERE id = $1',
        [id]
    );

    if (pedido.rowCount === 0) {
        throw new AppError(404, 'Pedido no encontrado');
    }

    // Restricción de acceso a pedidos ajenos
    if (!esAdministrador(req.usuario) && !esDueno(req.usuario, pedido.rows[0])) {
        throw new AppError(403, 'No puede consultar pedidos de otros clientes');
    }

    const detalles = await pool.query(
        `SELECT
            id,
            variante_id,
            nombre_producto,
            talla,
            color,
            cantidad,
            precio_unitario
         FROM detalle_pedido
         WHERE pedido_id = $1
         ORDER BY id`,
        [id]
    );

    res.status(200).json({
        pedido: pedido.rows[0],
        detalles: detalles.rows
    });
});

// ============================================
// POST: REGISTRAR UNA COMPRA
// ============================================
router.post('/', requerirAutenticacion, async (req, res) => {
    res.locals.transaction = 'place_order';

    const { items } = req.body ?? {};
    // El nombre es opcional: si no llega, se usa el del usuario autenticado.
    const nombre_cliente = req.body?.nombre_cliente ?? req.usuario.nombre;

    // Validar nombre del cliente
    if (typeof nombre_cliente !== 'string' ||
        !nombre_cliente.trim() ||
        [...nombre_cliente.trim()].length > 100) {
        throw new AppError(400, 'Nombre del cliente inválido');
    }

    // Validar lista de productos
    if (!Array.isArray(items) ||
        items.length === 0 ||
        items.length > 25) {
        throw new AppError(400, 'Debe incluir entre 1 y 25 productos');
    }

    // Validar variantes y cantidades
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

    let cliente;
    let confirmado = false;
    let errorConexion;

    try {

        cliente = await pool.connect();

        // INICIAR TRANSACCIÓN
        await cliente.query('BEGIN');

        // Consultar variantes bloqueando sus filas.
        // Evita compras simultáneas de la misma unidad.
        const variantes = await cliente.query(
            `SELECT
                v.id,
                v.stock,
                v.talla,
                v.color,
                p.nombre,
                p.precio
             FROM variantes_producto v
             INNER JOIN productos p
                ON p.id = v.producto_id
             WHERE v.id = ANY($1::integer[])
               AND p.activo = TRUE
             ORDER BY v.id
             FOR UPDATE OF v`,
            [[...ids].sort((a, b) => a - b)]
        );

        if (variantes.rowCount !== items.length) {
            throw new AppError(
                404,
                'Uno o más productos no existen'
            );
        }

        const datos = new Map(
            variantes.rows.map(v => [v.id, v])
        );

        let totalCentavos = 0;

        // Verificar stock y calcular total
        for (const item of items) {

            const variante = datos.get(item.variante_id);

            if (variante.stock < item.cantidad) {
                res.locals.logEvent = 'stock_insufficient';
                throw new AppError(
                    409,
                    `Stock insuficiente para ${variante.nombre}, talla ${variante.talla}`,
                    { detail: 'La cantidad solicitada supera el stock disponible.', action: 'Actualice la cantidad e intente nuevamente.' }
                );
            }

            totalCentavos +=
                convertirCentavos(variante.precio) *
                item.cantidad;
        }

        // Verificar capacidad del NUMERIC(10,2)
        if (totalCentavos > 9999999999) {
            throw new AppError(
                400,
                'El total del pedido es demasiado grande'
            );
        }

        const total = (totalCentavos / 100).toFixed(2);

        // Registrar el pedido
        const resultadoPedido = await cliente.query(
            `INSERT INTO pedidos
                (nombre_cliente, total, estado, usuario_id)
             VALUES ($1, $2, 'pendiente', $3)
             RETURNING *`,
            [nombre_cliente.trim(), total, req.usuario.id]
        );

        const pedido = resultadoPedido.rows[0];
        const detalles = [];

        // Registrar cada prenda comprada
        for (const item of items) {

            const variante = datos.get(item.variante_id);

            const stockAnterior = variante.stock;
            const stockNuevo = stockAnterior - item.cantidad;

            // Descontar inventario
            await cliente.query(
                `UPDATE variantes_producto
                 SET stock = $1
                 WHERE id = $2`,
                [stockNuevo, variante.id]
            );

            // Registrar detalle del pedido
            const detalle = await cliente.query(
                `INSERT INTO detalle_pedido
                 (pedido_id, variante_id, cantidad,
                  precio_unitario, nombre_producto,
                  talla, color)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)
                 RETURNING *`,
                [
                    pedido.id,
                    variante.id,
                    item.cantidad,
                    variante.precio,
                    variante.nombre,
                    variante.talla,
                    variante.color
                ]
            );

            detalles.push(detalle.rows[0]);

            // Registrar movimiento del inventario
            await cliente.query(
                `INSERT INTO movimientos_inventario
                 (variante_id, pedido_id, tipo,
                  cantidad_delta, stock_anterior,
                  stock_nuevo, motivo, usuario_id)
                 VALUES ($1, $2, 'SALIDA', $3, $4, $5, $6, $7)`,
                [
                    variante.id,
                    pedido.id,
                    -item.cantidad,
                    stockAnterior,
                    stockNuevo,
                    'Venta de producto',
                    req.usuario.id
                ]
            );
        }

        // Guardar todos los cambios
        await cliente.query('COMMIT');
        confirmado = true;
        logger.debug('Transacción confirmada', { type: 'transaction', event: 'transaction_committed', operation: res.locals.transaction });
        logger.info('Pedido registrado', {
            type: 'business', event: 'order_created', itemCount: detalles.length, status: 201
        });

        // **** NUEVO: notificar la compra en tiempo real
        const io = req.app.get('io');

        if (io) {
            // Solo lo reciben los administradores y el dueño del pedido.
            notificarPedido(io, 'order:new', pedido, { pedido, detalles });

            // El stock no es dato personal: lo reciben todos.
            io.emit('inventory:update');
        }

        res.status(201).json({
            mensaje: 'Pedido registrado correctamente',
            pedido,
            detalles
        });

    } catch (error) {
        if (cliente && !confirmado) errorConexion = await rollback(cliente, res.locals.transaction);
        throw error;
    } finally {
        if (cliente) cliente.release(errorConexion);
    }
});

// ============================================
// PATCH: ACTUALIZAR ESTADO DE UN PEDIDO
// Administrador: cualquier transición permitida.
// Cliente: solo cancelar su propio pedido mientras está 'pendiente'.
// Al cancelar se devuelve el stock en la MISMA transacción.
// ============================================
router.patch('/:id/estado', requerirAutenticacion, async (req, res) => {
    res.locals.transaction = 'update_order_status';

    const { id } = req.params;
    const { estado, observacion } = req.body ?? {};

    if (!idPedidoValido(id)) {
        throw new AppError(400, 'ID de pedido inválido');
    }

    if (!ESTADOS.includes(estado)) {
        throw new AppError(400, 'Estado no permitido');
    }

    if (observacion !== undefined && (typeof observacion !== 'string' || [...observacion].length > 500)) {
        throw new AppError(400, 'La observación admite hasta 500 caracteres');
    }

    const admin = esAdministrador(req.usuario);
    if (!admin && estado !== 'cancelado') {
        throw new AppError(403, 'Solo un administrador puede cambiar el estado del pedido');
    }

    let cliente;
    let confirmado = false;
    let errorConexion;
    const devoluciones = [];

    try {
        cliente = await pool.connect();
        await cliente.query('BEGIN');

        // Bloquear el pedido: dos cambios simultáneos (por ejemplo, dos cancelaciones)
        // se ejecutan uno después del otro y el segundo ve el estado ya actualizado.
        const actual = await cliente.query(
            'SELECT * FROM pedidos WHERE id = $1 FOR UPDATE',
            [id]
        );

        if (actual.rowCount === 0) {
            throw new AppError(404, 'Pedido no encontrado');
        }

        const pedido = actual.rows[0];
        const estadoAnterior = pedido.estado;

        if (!admin) {
            if (!esDueno(req.usuario, pedido)) {
                throw new AppError(403, 'No puede modificar pedidos de otros clientes');
            }
            if (estadoAnterior !== 'pendiente') {
                throw new AppError(409, 'Solo puede cancelar pedidos pendientes', {
                    action: 'Contacte a la tienda para gestionar este pedido.'
                });
            }
        }

        if (!TRANSICIONES[estadoAnterior].includes(estado)) {
            res.locals.logEvent = 'invalid_status_transition';
            throw new AppError(409, `No se puede pasar de '${estadoAnterior}' a '${estado}'`, {
                detail: TRANSICIONES[estadoAnterior].length
                    ? `Desde '${estadoAnterior}' solo se permite: ${TRANSICIONES[estadoAnterior].join(', ')}.`
                    : `'${estadoAnterior}' es un estado final.`,
                action: 'Actualice la lista de pedidos e intente nuevamente.'
            });
        }

        const resultado = await cliente.query(
            `UPDATE pedidos
             SET estado = $1, actualizado_en = NOW()
             WHERE id = $2
             RETURNING *`,
            [estado, id]
        );

        await cliente.query(
            `INSERT INTO historial_estado_pedido
             (pedido_id, estado_anterior, estado_nuevo, cambiado_por, observacion)
             VALUES ($1, $2, $3, $4, $5)`,
            [id, estadoAnterior, estado, req.usuario.id, observacion?.trim() || null]
        );

        // Devolución de stock al cancelar
        if (estado === 'cancelado') {
            const detalles = await cliente.query(
                `SELECT variante_id, SUM(cantidad)::integer AS cantidad
                 FROM detalle_pedido
                 WHERE pedido_id = $1
                 GROUP BY variante_id
                 ORDER BY variante_id`,
                [id]
            );

            // Bloquear las variantes en orden de id, igual que la compra,
            // para no generar interbloqueos con compras concurrentes.
            const variantes = await cliente.query(
                `SELECT id, stock
                 FROM variantes_producto
                 WHERE id = ANY($1::integer[])
                 ORDER BY id
                 FOR UPDATE`,
                [detalles.rows.map((d) => d.variante_id)]
            );
            const stockPorVariante = new Map(variantes.rows.map((v) => [v.id, v.stock]));

            for (const detalle of detalles.rows) {
                const stockAnterior = stockPorVariante.get(detalle.variante_id);
                if (stockAnterior === undefined) {
                    throw new Error(`La variante ${detalle.variante_id} del pedido ya no existe`);
                }
                const stockNuevo = stockAnterior + detalle.cantidad;

                await cliente.query(
                    'UPDATE variantes_producto SET stock = $1 WHERE id = $2',
                    [stockNuevo, detalle.variante_id]
                );

                await cliente.query(
                    `INSERT INTO movimientos_inventario
                     (variante_id, pedido_id, usuario_id, tipo,
                      cantidad_delta, stock_anterior, stock_nuevo, motivo)
                     VALUES ($1, $2, $3, 'DEVOLUCION', $4, $5, $6, $7)`,
                    [
                        detalle.variante_id,
                        id,
                        req.usuario.id,
                        detalle.cantidad,
                        stockAnterior,
                        stockNuevo,
                        'Devolución por cancelación del pedido'
                    ]
                );

                devoluciones.push({ variante_id: detalle.variante_id, cantidad: detalle.cantidad, stock_nuevo: stockNuevo });
            }
        }

        await cliente.query('COMMIT');
        confirmado = true;
        logger.debug('Transacción confirmada', { type: 'transaction', event: 'transaction_committed', operation: res.locals.transaction });
        logger.info('Estado de pedido actualizado', {
            type: 'business', event: 'order_status_updated', orderStatus: estado, status: 200
        });

        const pedidoActualizado = resultado.rows[0];

        // Los eventos se emiten después del COMMIT.
        const io = req.app.get('io');
        if (io) {
            notificarPedido(io, 'order:status', pedidoActualizado, pedidoActualizado);
            if (devoluciones.length) io.emit('inventory:update');
        }

        res.status(200).json({
            mensaje: estado === 'cancelado'
                ? 'Pedido cancelado y stock devuelto correctamente'
                : 'Estado actualizado correctamente',
            pedido: pedidoActualizado,
            devoluciones
        });
    } catch (error) {
        if (cliente && !confirmado) errorConexion = await rollback(cliente, res.locals.transaction);
        throw error;
    } finally {
        if (cliente) cliente.release(errorConexion);
    }
});

module.exports = router;
module.exports.TRANSICIONES = TRANSICIONES;
