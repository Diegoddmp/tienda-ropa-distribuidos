// Pagos SIMULADOS (sin dinero real ni pasarela externa).
// POST /api/pagos/checkout: valida la tarjeta de prueba, calcula el total en el servidor y,
// si el pago se aprueba, crea pedido + detalle + pago + descuento de stock en UNA transacción.
// Si se rechaza, solo queda registrado el intento rechazado: ni pedido ni descuento de stock.
const express = require('express');
const { randomBytes } = require('node:crypto');
const { STATUS_CODES } = require('node:http');

const { pool } = require('../config/db');
const { AppError } = require('../lib/http-errors');
const { rollback } = require('../lib/rollback');
const { logger } = require('../lib/logger');
const { requerirAutenticacion, esAdministrador } = require('../lib/auth');
const { notificarPedido } = require('../sockets/pedidosSocket');
const { obtenerVariantes } = require('../lib/catalogo');
const { validarCompra, calcularTotal, centavosATexto, bloquearYVerificarStock, registrarPedido } = require('../lib/ventas');
const { validarTarjeta, tarjetasPublicas } = require('../lib/tarjetas');

const router = express.Router();
const CLAVE_VALIDA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REFERENCIA_VALIDA = /^SIM-[A-Z0-9-]{6,36}$/;

function nuevaReferencia() {
    return `SIM-${Date.now().toString(36).toUpperCase()}-${randomBytes(4).toString('hex').toUpperCase()}`;
}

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

// 402 con el formato uniforme de errores más el pago rechazado.
function responderRechazo(res, pago) {
    const message = `Pago rechazado: ${pago.motivo || 'la tarjeta de prueba fue rechazada'}`;
    res.status(402).json({
        success: false,
        status: 402,
        error: STATUS_CODES[402],
        message,
        detail: 'No se creó el pedido ni se descontó stock. Este es un pago simulado.',
        action: 'Intente con otra tarjeta de prueba.',
        timestamp: new Date().toISOString(),
        mensaje: message,
        pago: pagoPublico(pago)
    });
}

async function detallePedido(pedidoId) {
    const [pedido, detalles] = await Promise.all([
        pool.query('SELECT * FROM pedidos WHERE id = $1', [pedidoId]),
        pool.query(
            `SELECT id, variante_id, nombre_producto, talla, color, cantidad, precio_unitario
             FROM detalle_pedido WHERE pedido_id = $1 ORDER BY id`,
            [pedidoId]
        )
    ]);
    return { pedido: pedido.rows[0] || null, detalles: detalles.rows };
}

// Repite la respuesta de un intento ya procesado con la misma clave (idempotencia).
async function responderExistente(res, pago) {
    logger.info('Intento de pago repetido: se devuelve el resultado original', {
        type: 'business', event: 'payment_replayed', paymentStatus: pago.estado
    });
    if (pago.estado === 'rechazado') return responderRechazo(res, pago);
    if (pago.estado === 'pendiente') {
        throw new AppError(409, 'El pago se está procesando', { action: 'Espere unos segundos y consulte sus pedidos.' });
    }
    const { pedido, detalles } = await detallePedido(pago.pedido_id);
    res.status(200).json({
        mensaje: 'Este pago ya fue procesado',
        repetido: true,
        pago: pagoPublico(pago),
        pedido: pedido && { ...pedido, estado_pago: pago.estado },
        detalles
    });
}

async function buscarPorClave(usuarioId, clave) {
    const resultado = await pool.query(
        'SELECT * FROM pagos WHERE usuario_id = $1 AND clave_idempotencia = $2',
        [usuarioId, clave]
    );
    return resultado.rows[0] || null;
}

// ============================================
// GET /api/pagos/tarjetas-prueba (público)
// ============================================
router.get('/tarjetas-prueba', (_req, res) => {
    res.status(200).json({ simulado: true, moneda: 'USD', tarjetas: tarjetasPublicas() });
});

// ============================================
// POST /api/pagos/checkout
// Encabezado obligatorio: Idempotency-Key: <uuid> (uno por intento de compra).
// ============================================
router.post('/checkout', requerirAutenticacion, async (req, res) => {
    res.locals.transaction = 'checkout_payment';

    const clave = req.headers['idempotency-key'];
    if (typeof clave !== 'string' || !CLAVE_VALIDA.test(clave)) {
        throw new AppError(400, 'Falta el encabezado Idempotency-Key o no es un UUID', {
            action: 'Genere un identificador único por intento de compra.'
        });
    }

    const { nombre, items, ids } = validarCompra(req.body, req.usuario);
    const { tarjeta, ultimos4 } = validarTarjeta(req.body?.tarjeta);

    // Doble clic / reintento: si la clave ya se usó, se devuelve el mismo resultado sin cobrar de nuevo.
    const previo = await buscarPorClave(req.usuario.id, clave);
    if (previo) return responderExistente(res, previo);

    // El total se calcula con los precios vigentes de Catalog, nunca con importes del navegador.
    const catalogo = await obtenerVariantes(ids);
    const totalCentavos = calcularTotal(items, catalogo);
    const monto = centavosATexto(totalCentavos);

    // ---------- Pago rechazado: solo se registra el intento ----------
    if (tarjeta.resultado === 'rechazado') {
        const insertado = await pool.query(
            `INSERT INTO pagos
             (referencia, usuario_id, clave_idempotencia, monto, metodo, marca, ultimos4, estado, motivo)
             VALUES ($1, $2, $3, $4, 'tarjeta_simulada', $5, $6, 'rechazado', $7)
             ON CONFLICT (usuario_id, clave_idempotencia) DO NOTHING
             RETURNING *`,
            [nuevaReferencia(), req.usuario.id, clave, monto, tarjeta.marca, ultimos4, tarjeta.descripcion]
        );
        const pago = insertado.rows[0] || await buscarPorClave(req.usuario.id, clave);
        if (!insertado.rows[0]) return responderExistente(res, pago);

        res.locals.logEvent = 'payment_rejected';
        logger.warn('Pago simulado rechazado', {
            type: 'business', event: 'payment_rejected', paymentMethod: 'tarjeta_simulada',
            cardBrand: tarjeta.marca, status: 402
        });
        return responderRechazo(res, pago);
    }

    // ---------- Pago aprobado: pedido + pago + stock en una sola transacción ----------
    let cliente;
    let confirmado = false;
    let errorConexion;

    try {
        cliente = await pool.connect();
        await cliente.query('BEGIN');

        // Reservar la clave primero. Si otra petición con la misma clave está en curso,
        // PostgreSQL espera a que termine; si confirmó, aquí no se inserta nada.
        const reserva = await cliente.query(
            `INSERT INTO pagos
             (referencia, usuario_id, clave_idempotencia, monto, metodo, marca, ultimos4, estado)
             VALUES ($1, $2, $3, $4, 'tarjeta_simulada', $5, $6, 'pendiente')
             ON CONFLICT (usuario_id, clave_idempotencia) DO NOTHING
             RETURNING id`,
            [nuevaReferencia(), req.usuario.id, clave, monto, tarjeta.marca, ultimos4]
        );
        if (reserva.rowCount === 0) {
            await cliente.query('ROLLBACK');
            confirmado = true; // ya se cerró la transacción
            return responderExistente(res, await buscarPorClave(req.usuario.id, clave));
        }

        const stock = await bloquearYVerificarStock(cliente, items, ids, catalogo, res);
        const { pedido, detalles } = await registrarPedido(cliente, {
            usuario: req.usuario, nombre, items, catalogo, stock, totalCentavos
        });

        const pagoAprobado = await cliente.query(
            `UPDATE pagos
             SET estado = 'aprobado', pedido_id = $1, motivo = $2, actualizado_en = NOW()
             WHERE id = $3
             RETURNING *`,
            [pedido.id, tarjeta.descripcion, reserva.rows[0].id]
        );

        await cliente.query('COMMIT');
        confirmado = true;
        const pago = pagoAprobado.rows[0];
        logger.debug('Transacción confirmada', { type: 'transaction', event: 'transaction_committed', operation: res.locals.transaction });
        logger.info('Pago simulado aprobado y pedido registrado', {
            type: 'business', event: 'payment_approved', paymentMethod: 'tarjeta_simulada',
            cardBrand: tarjeta.marca, itemCount: detalles.length, status: 201
        });

        const pedidoConPago = {
            ...pedido,
            estado_pago: 'aprobado',
            referencia_pago: pago.referencia,
            metodo_pago: pago.metodo,
            marca_pago: pago.marca,
            ultimos4_pago: pago.ultimos4
        };

        // Eventos después del COMMIT: el pedido solo para administradores y el dueño.
        const io = req.app.get('io');
        if (io) {
            notificarPedido(io, 'order:new', pedido, { pedido: pedidoConPago, detalles });
            io.emit('inventory:update');
        }

        res.status(201).json({
            mensaje: 'Pago aprobado (simulado). Pedido registrado correctamente',
            pago: pagoPublico(pago),
            pedido: pedidoConPago,
            detalles
        });
    } catch (error) {
        if (cliente && !confirmado) errorConexion = await rollback(cliente, res.locals.transaction);
        if (error instanceof AppError && error.status === 409) {
            // Sin stock: la transacción se revirtió completa, no hubo cobro.
            error.detail = `${error.detail} No se realizó ningún cobro.`;
        }
        throw error;
    } finally {
        if (cliente) cliente.release(errorConexion);
    }
});

// ============================================
// GET /api/pagos: el cliente ve los suyos; el administrador, todos.
// ============================================
router.get('/', requerirAutenticacion, async (req, res) => {
    const admin = esAdministrador(req.usuario);
    const resultado = await pool.query(
        `SELECT * FROM pagos
         ${admin ? '' : 'WHERE usuario_id = $1'}
         ORDER BY id DESC
         LIMIT 200`,
        admin ? [] : [req.usuario.id]
    );
    res.status(200).json(resultado.rows.map((fila) => ({
        ...pagoPublico(fila),
        ...(admin ? { usuario_id: Number(fila.usuario_id) } : {})
    })));
});

// ============================================
// GET /api/pagos/:referencia
// ============================================
router.get('/:referencia', requerirAutenticacion, async (req, res) => {
    const { referencia } = req.params;
    if (!REFERENCIA_VALIDA.test(referencia)) throw new AppError(400, 'Referencia de pago inválida');

    const resultado = await pool.query('SELECT * FROM pagos WHERE referencia = $1', [referencia]);
    const pago = resultado.rows[0];
    if (!pago) throw new AppError(404, 'Pago no encontrado');
    if (!esAdministrador(req.usuario) && String(pago.usuario_id) !== String(req.usuario.id)) {
        throw new AppError(403, 'No puede consultar pagos de otros clientes');
    }
    res.status(200).json(pagoPublico(pago));
});

module.exports = router;
