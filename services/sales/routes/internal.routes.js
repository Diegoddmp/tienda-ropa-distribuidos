// Rutas internas de Sales para otros servicios (no pasan por el Gateway).
const express = require('express');
const { pool } = require('../config/db');
const { AppError } = require('../lib/http-errors');
const { rollback } = require('../lib/rollback');
const { logger } = require('../lib/logger');
const { soloInterno } = require('../lib/internal');

const router = express.Router();
router.use(soloInterno);

function listaIds(texto) {
    if (typeof texto !== 'string' || !/^\d+(,\d+){0,499}$/.test(texto)) return null;
    const ids = [...new Set(texto.split(',').map(Number))];
    return ids.every((id) => id > 0 && id <= 2147483647) ? ids : null;
}

// GET /internal/inventario?variantes=1,2,3 → [{ variante_id, stock }]
// Catalog lo usa para mostrar la disponibilidad en el catálogo.
router.get('/inventario', async (req, res) => {
    const ids = listaIds(req.query.variantes);
    if (!ids) throw new AppError(400, 'Lista de variantes inválida');
    const resultado = await pool.query(
        'SELECT variante_id, stock FROM inventario WHERE variante_id = ANY($1::integer[])',
        [ids]
    );
    res.json(resultado.rows);
});

// POST /internal/inventario → registra el stock inicial de variantes nuevas.
// Cuerpo: { usuario_id, variantes: [{ variante_id, producto_id, stock }] }
// Idempotente: si la variante ya tiene inventario, no se modifica.
router.post('/inventario', async (req, res) => {
    res.locals.transaction = 'initial_inventory';
    const { variantes, usuario_id: usuarioId } = req.body ?? {};
    if (!Array.isArray(variantes) || !variantes.length || variantes.length > 100 ||
        !variantes.every((v) => v &&
            Number.isInteger(v.variante_id) && v.variante_id > 0 &&
            Number.isInteger(v.producto_id) && v.producto_id > 0 &&
            Number.isInteger(v.stock) && v.stock >= 0 && v.stock <= 2147483647)) {
        throw new AppError(400, 'Variantes de inventario inválidas');
    }
    if (usuarioId != null && (!Number.isSafeInteger(usuarioId) || usuarioId <= 0)) {
        throw new AppError(400, 'Usuario inválido');
    }

    let cliente;
    let confirmado = false;
    let errorConexion;
    try {
        cliente = await pool.connect();
        await cliente.query('BEGIN');
        let creadas = 0;
        for (const v of [...variantes].sort((a, b) => a.variante_id - b.variante_id)) {
            const insertada = await cliente.query(
                `INSERT INTO inventario (variante_id, producto_id, stock)
                 VALUES ($1, $2, $3)
                 ON CONFLICT (variante_id) DO NOTHING
                 RETURNING variante_id`,
                [v.variante_id, v.producto_id, v.stock]
            );
            if (!insertada.rowCount) {
                const existente = await cliente.query('SELECT producto_id FROM inventario WHERE variante_id = $1', [v.variante_id]);
                if (existente.rows[0]?.producto_id !== v.producto_id) throw new AppError(409, 'La variante ya pertenece a otro producto');
            }
            if (insertada.rowCount && v.stock > 0) {
                await cliente.query(
                    `INSERT INTO movimientos_inventario
                     (variante_id, tipo, cantidad_delta, stock_anterior, stock_nuevo, motivo, usuario_id)
                     VALUES ($1, 'INGRESO', $2, 0, $2, 'Stock inicial del producto', $3)`,
                    [v.variante_id, v.stock, usuarioId ?? null]
                );
            }
            creadas += insertada.rowCount;
        }
        await cliente.query('COMMIT');
        confirmado = true;
        logger.info('Stock inicial registrado', {
            type: 'business', event: 'inventory_initialized', variantCount: creadas, status: 201
        });
        res.status(201).json({ creadas });
    } catch (error) {
        if (cliente && !confirmado) errorConexion = await rollback(cliente, res.locals.transaction);
        throw error;
    } finally {
        if (cliente) cliente.release(errorConexion);
    }
});

router.post('/inventario/notificar', (req, res) => {
    req.app.get('io')?.emit('inventory:update');
    res.sendStatus(204);
});

module.exports = router;
