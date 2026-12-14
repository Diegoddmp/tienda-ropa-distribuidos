const express = require('express');
const router = express.Router();
const { pool } = require('../config/db');
const { AppError } = require('../lib/http-errors');
const { rollback } = require('../lib/rollback');
const { logger } = require('../lib/logger');
const { idEnteroValido } = require('../lib/validation');
const { soloAdministrador } = require('../lib/auth');
const { obtenerVariantes } = require('../lib/catalogo');

// Une las filas de inventario (sales_db) con nombre, talla y color de Catalog.
// Solo se muestran variantes de productos activos.
async function conDatosDeCatalogo(filas) {
    const catalogo = await obtenerVariantes(filas.map((f) => f.variante_id));
    return filas
        .map((fila) => {
            const variante = catalogo.get(fila.variante_id);
            if (!variante || variante.activo === false) return null;
            return {
                variante_id: fila.variante_id,
                producto: variante.nombre,
                talla: variante.talla,
                color: variante.color,
                stock: fila.stock
            };
        })
        .filter(Boolean);
}

// ============================================
// GET - CONSULTAR TODO EL INVENTARIO
// ============================================
router.get('/', async (_req, res) => {
    const resultado = await pool.query('SELECT variante_id, stock FROM inventario ORDER BY variante_id');
    const filas = await conDatosDeCatalogo(resultado.rows);
    filas.sort((a, b) =>
        a.producto.localeCompare(b.producto) || a.talla.localeCompare(b.talla) || a.color.localeCompare(b.color));
    res.status(200).json(filas);
});

// GET: Consultar inventario de un producto
router.get('/producto/:id', async (req, res) => {
    const { id } = req.params;
    if (!idEnteroValido(id)) throw new AppError(400, 'ID de producto inválido');

    const resultado = await pool.query(
        'SELECT variante_id, stock FROM inventario WHERE producto_id = $1 ORDER BY variante_id',
        [id]
    );
    res.status(200).json(await conDatosDeCatalogo(resultado.rows));
});

// PATCH: Actualizar stock de una variante
router.patch('/variante/:id', ...soloAdministrador, async (req, res) => {
    res.locals.transaction = 'adjust_inventory';
    const { id } = req.params;
    const { stock, motivo } = req.body ?? {};

    if (!idEnteroValido(id)) {
        throw new AppError(400, 'ID de variante inválido');
    }

    if (!Number.isInteger(stock) || stock < 0) {
        throw new AppError(400, 'El stock debe ser un entero mayor o igual a cero');
    }

    if (stock > 2147483647) throw new AppError(400, 'El stock está fuera del rango permitido');
    if (motivo != null && (typeof motivo !== 'string' || [...motivo].length > 300)) {
        throw new AppError(400, 'El motivo debe ser texto de hasta 300 caracteres');
    }

    let cliente;
    let confirmado = false;
    let errorConexion;

    try {
        cliente = await pool.connect();
        await cliente.query('BEGIN');

        // Bloquear la variante para evitar cambios simultáneos
        const actual = await cliente.query(
            `SELECT variante_id, producto_id, stock
             FROM inventario
             WHERE variante_id = $1
             FOR UPDATE`,
            [id]
        );

        if (actual.rowCount === 0) {
            throw new AppError(404, 'Variante no encontrada');
        }

        const stockAnterior = actual.rows[0].stock;
        const diferencia = stock - stockAnterior;

        const resultado = await cliente.query(
            `UPDATE inventario
             SET stock = $1, actualizado_en = NOW()
             WHERE variante_id = $2
             RETURNING variante_id AS id, producto_id, stock`,
            [stock, id]
        );

        // Registrar el movimiento si realmente cambió el stock
        if (diferencia !== 0) {
            await cliente.query(
                `INSERT INTO movimientos_inventario
                 (variante_id, tipo, cantidad_delta,
                  stock_anterior, stock_nuevo, motivo, usuario_id)
                 VALUES ($1, 'AJUSTE', $2, $3, $4, $5, $6)`,
                [
                    id,
                    diferencia,
                    stockAnterior,
                    stock,
                    motivo || 'Actualización manual de inventario',
                    req.usuario.id // administrador que hizo el ajuste (trazabilidad)
                ]
            );
        }

        await cliente.query('COMMIT');
        confirmado = true;
        logger.debug('Transacción confirmada', { type: 'transaction', event: 'transaction_committed', operation: res.locals.transaction });
        logger.info('Ajuste de inventario confirmado', {
            type: 'business', event: 'inventory_adjusted', variantId: actual.rows[0].variante_id,
            changed: diferencia !== 0, status: 200
        });
        const io = req.app.get('io');
        if (io) io.emit('inventory:update');

        res.status(200).json({
            mensaje: 'Inventario actualizado correctamente',
            variante: resultado.rows[0]
        });

    } catch (error) {
        if (cliente && !confirmado) errorConexion = await rollback(cliente, res.locals.transaction);
        throw error;
    } finally {
        if (cliente) cliente.release(errorConexion);
    }
});

module.exports = router;
