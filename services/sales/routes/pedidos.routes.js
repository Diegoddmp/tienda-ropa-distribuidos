const express = require('express');
const router = express.Router();

const { pool } = require('../config/db');

const { AppError } = require('../lib/http-errors');
const { rollback } = require('../lib/rollback');
const { logger } = require('../lib/logger');
const { idPedidoValido } = require('../lib/validation');
const { requerirAutenticacion, esAdministrador } = require('../lib/auth');
const { notificarPedido } = require('../sockets/pedidosSocket');
const { obtenerVariantes } = require('../lib/catalogo');
const { validarCompra, calcularTotal, bloquearYVerificarStock, registrarPedido } = require('../lib/ventas');

// Transiciones permitidas del ciclo de vida (entrega) de un pedido.
// 'entregado' y 'cancelado' son estados finales: no se puede salir de ellos.
// El estado del PAGO es independiente y vive en la tabla pagos.
const TRANSICIONES = Object.freeze({
    pendiente: ['preparando', 'cancelado'],
    preparando: ['enviado', 'cancelado'],
    enviado: ['entregado'],
    entregado: [],
    cancelado: []
});
const ESTADOS = Object.keys(TRANSICIONES);

// Pago vigente del pedido (aprobado o reembolsado). Pedidos sin pago: 'sin_pago'.
const COLUMNAS_PAGO = `
    COALESCE(pg.estado, 'sin_pago') AS estado_pago,
    pg.referencia AS referencia_pago,
    pg.metodo AS metodo_pago,
    pg.marca AS marca_pago,
    pg.ultimos4 AS ultimos4_pago`;
const JOIN_PAGO = `
    LEFT JOIN LATERAL (
        SELECT estado, referencia, metodo, marca, ultimos4
        FROM pagos
        WHERE pagos.pedido_id = p.id AND pagos.estado IN ('aprobado', 'reembolsado')
        ORDER BY pagos.id DESC
        LIMIT 1
    ) pg ON TRUE`;

// Un cliente solo puede ver y cancelar sus propios pedidos.
function esDueno(usuario, pedido) {
    return pedido.usuario_id !== null && String(pedido.usuario_id) === String(usuario.id);
}

// ============================================
// GET: LISTAR PEDIDOS
// ============================================
router.get('/', requerirAutenticacion, async (req, res) => {
    // El administrador ve todos los pedidos; el cliente, solo los suyos.
    const admin = esAdministrador(req.usuario);
    const resultado = await pool.query(`
        SELECT
            p.id,
            p.usuario_id,
            p.nombre_cliente,
            p.total,
            p.estado,
            p.fecha_pedido,
            ${COLUMNAS_PAGO}
        FROM pedidos p
        ${JOIN_PAGO}
        ${admin ? '' : 'WHERE p.usuario_id = $1'}
        ORDER BY p.id DESC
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
        `SELECT p.*, ${COLUMNAS_PAGO}
         FROM pedidos p
         ${JOIN_PAGO}
         WHERE p.id = $1`,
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
        `SELECT id, variante_id, nombre_producto, talla, color, cantidad, precio_unitario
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
// POST: REGISTRAR UNA COMPRA (sin pago; queda con estado de pago 'sin_pago').
// El checkout de la tienda usa POST /api/pagos/checkout, que paga y crea el pedido juntos.
// ============================================
router.post('/', requerirAutenticacion, async (req, res) => {
    res.locals.transaction = 'place_order';
    const { nombre, items, ids } = validarCompra(req.body, req.usuario);

    // Precios y nombres desde Catalog ANTES de abrir la transacción (no se retienen bloqueos durante HTTP).
    const catalogo = await obtenerVariantes(ids);
    const totalCentavos = calcularTotal(items, catalogo);

    let cliente;
    let confirmado = false;
    let errorConexion;

    try {
        cliente = await pool.connect();
        await cliente.query('BEGIN');

        // Bloqueo de las filas de inventario: evita vender dos veces la misma unidad.
        const stock = await bloquearYVerificarStock(cliente, items, ids, catalogo, res);
        const { pedido, detalles } = await registrarPedido(cliente, {
            usuario: req.usuario, nombre, items, catalogo, stock, totalCentavos
        });

        await cliente.query('COMMIT');
        confirmado = true;
        logger.debug('Transacción confirmada', { type: 'transaction', event: 'transaction_committed', operation: res.locals.transaction });
        logger.info('Pedido registrado', {
            type: 'business', event: 'order_created', itemCount: detalles.length, status: 201
        });

        // Notificar después del COMMIT
        const io = req.app.get('io');
        if (io) {
            // Solo lo reciben los administradores y el dueño del pedido.
            notificarPedido(io, 'order:new', pedido, { pedido: { ...pedido, estado_pago: 'sin_pago' }, detalles });
            // El stock no es dato personal: lo reciben todos.
            io.emit('inventory:update');
        }

        res.status(201).json({
            mensaje: 'Pedido registrado correctamente',
            pedido: { ...pedido, estado_pago: 'sin_pago' },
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
// Al cancelar se devuelve el stock y el pago aprobado pasa a 'reembolsado' (simulado),
// todo en la MISMA transacción.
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
    let pagoReembolsado = null;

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

        if (estado === 'cancelado') {
            // Devolución de stock. Como 'cancelado' es final, no puede ejecutarse dos veces.
            const detalles = await cliente.query(
                `SELECT variante_id, SUM(cantidad)::integer AS cantidad
                 FROM detalle_pedido
                 WHERE pedido_id = $1
                 GROUP BY variante_id
                 ORDER BY variante_id`,
                [id]
            );

            // Bloquear el inventario en orden de id, igual que la compra,
            // para no generar interbloqueos con compras concurrentes.
            const inventario = await cliente.query(
                `SELECT variante_id, stock
                 FROM inventario
                 WHERE variante_id = ANY($1::integer[])
                 ORDER BY variante_id
                 FOR UPDATE`,
                [detalles.rows.map((d) => d.variante_id)]
            );
            const stockPorVariante = new Map(inventario.rows.map((v) => [v.variante_id, v.stock]));

            for (const detalle of detalles.rows) {
                const stockAnterior = stockPorVariante.get(detalle.variante_id) ?? 0;
                const stockNuevo = stockAnterior + detalle.cantidad;

                // Si la fila de inventario no existiera (dato histórico), se crea con lo devuelto;
                // producto_id 0 marca que el producto se completa luego desde Catalog.
                await cliente.query(
                    `INSERT INTO inventario (variante_id, producto_id, stock)
                     VALUES ($1, 0, $2)
                     ON CONFLICT (variante_id) DO UPDATE SET stock = EXCLUDED.stock, actualizado_en = NOW()`,
                    [detalle.variante_id, stockNuevo]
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

            // Reembolso SIMULADO del pago aprobado (no mueve dinero real).
            const reembolso = await cliente.query(
                `UPDATE pagos
                 SET estado = 'reembolsado', motivo = 'Reembolso simulado por cancelación del pedido', actualizado_en = NOW()
                 WHERE pedido_id = $1 AND estado = 'aprobado'
                 RETURNING referencia, estado`,
                [id]
            );
            pagoReembolsado = reembolso.rows[0] || null;
        }

        // Estado de pago del pedido, leído dentro de la misma transacción.
        const pagoActual = await cliente.query(
            `SELECT ${COLUMNAS_PAGO} FROM pedidos p ${JOIN_PAGO} WHERE p.id = $1`,
            [id]
        );

        await cliente.query('COMMIT');
        confirmado = true;
        logger.debug('Transacción confirmada', { type: 'transaction', event: 'transaction_committed', operation: res.locals.transaction });
        logger.info('Estado de pedido actualizado', {
            type: 'business', event: 'order_status_updated', orderStatus: estado, status: 200
        });
        if (pagoReembolsado) {
            logger.info('Pago simulado reembolsado por cancelación', {
                type: 'business', event: 'payment_refunded', status: 200
            });
        }

        const pedidoActualizado = { ...resultado.rows[0], ...(pagoActual.rows[0] || {}) };

        // Los eventos se emiten después del COMMIT.
        const io = req.app.get('io');
        if (io) {
            notificarPedido(io, 'order:status', pedidoActualizado, pedidoActualizado);
            if (devoluciones.length) io.emit('inventory:update');
        }

        res.status(200).json({
            mensaje: estado === 'cancelado'
                ? (pagoReembolsado
                    ? 'Pedido cancelado, stock devuelto y pago reembolsado (simulado)'
                    : 'Pedido cancelado y stock devuelto correctamente')
                : 'Estado actualizado correctamente',
            pedido: pedidoActualizado,
            devoluciones,
            pago: pagoReembolsado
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
