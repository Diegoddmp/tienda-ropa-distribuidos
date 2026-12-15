const express = require('express');
const { pool } = require('../config/db');
const { soloAdministrador } = require('../lib/auth');
const { AppError } = require('../lib/http-errors');
const { rollback } = require('../lib/rollback');
const { encolarInventario, asegurarInventarioListo } = require('../lib/altas-inventario');
const { stockDeVariantes, avisarInventarioDisponible } = require('../lib/inventario');

const router = express.Router({ mergeParams: true });
const tallas = ['XS', 'S', 'M', 'L', 'XL', 'UNICA'];

router.use((req, _res, next) => {
    if (!idValido(req.params.productoId)) throw new AppError(400, 'ID de producto inválido');
    next();
});

router.param('id', (_req, _res, next, id) => {
    if (!idValido(id)) throw new AppError(400, 'ID de variante inválido');
    next();
});

function idValido(id) {
    return /^\d+$/.test(id) && Number(id) > 0 && Number(id) <= 2147483647;
}

function datosVariante(body) {
    const { talla, color, sku = null } = body;
    if (!tallas.includes(talla) || typeof color !== 'string' || !color.trim() || [...color.trim()].length > 50 ||
        (sku !== null && (typeof sku !== 'string' || !sku.trim() || [...sku.trim()].length > 80))) {
        throw new AppError(400, 'Talla, color o SKU inválidos');
    }
    return [talla, color.trim(), sku?.trim() ?? null];
}

function verificarEncontrada(resultado) {
    if (!resultado.rowCount) throw new AppError(404, 'Variante no encontrada');
    return resultado.rows[0];
}

async function variantesVisibles(producto, id = null) {
    const existe = await pool.query('SELECT 1 FROM productos WHERE id = $1 AND activo AND NOT inventario_pendiente', [producto]);
    if (!existe.rowCount) throw new AppError(404, 'Producto no encontrado');
    const resultado = await pool.query(
        `SELECT id, producto_id, talla, color, sku FROM variantes_producto
         WHERE producto_id = $1 AND ($2::integer IS NULL OR id = $2) AND activo AND NOT inventario_pendiente ORDER BY id`,
        [producto, id]
    );
    if (id != null) verificarEncontrada(resultado);
    return resultado.rows;
}

router.get(['/', '/:id'], async (req, res) => {
    const variantes = await variantesVisibles(req.params.productoId, req.params.id);
    const stock = await stockDeVariantes(variantes.map((v) => v.id));
    res.setHeader('X-Stock-Disponible', stock ? 'true' : 'false');
    const datos = variantes.map((v) => ({ ...v, stock: stock ? stock.get(v.id) ?? 0 : null }));
    res.json(req.params.id ? datos[0] : datos);
});

router.post('/', ...soloAdministrador, async (req, res) => {
    const body = req.body ?? {};
    const datos = datosVariante(body);
    if (!Number.isInteger(body.stock) || body.stock < 0 || body.stock > 2147483647) throw new AppError(400, 'Stock inicial inválido');

    const cliente = await pool.connect();
    let errorConexion;
    let variante;
    let alta;
    try {
        await cliente.query('BEGIN');
        const producto = await cliente.query(
            'SELECT id FROM productos WHERE id = $1 AND activo AND NOT inventario_pendiente FOR UPDATE', [req.params.productoId]
        );
        if (!producto.rowCount) throw new AppError(404, 'Producto no encontrado');
        const r = await cliente.query(
            `INSERT INTO variantes_producto (talla, color, sku, producto_id, inventario_pendiente)
             VALUES ($1, $2, $3, $4, TRUE) RETURNING *`, [...datos, req.params.productoId]
        );
        variante = { ...r.rows[0], stock: body.stock };
        alta = await encolarInventario(cliente, variante.producto_id, [variante], req.usuario.id, false);
        await cliente.query('COMMIT');
    } catch (error) {
        errorConexion = await rollback(cliente, 'create_variant');
        throw error;
    } finally {
        cliente.release(errorConexion);
    }
    const lista = await asegurarInventarioListo(pool, alta);
    variante.inventario_pendiente = !lista;
    res.status(lista ? 201 : 202).location('/api/productos/' + variante.producto_id + '/variantes/' + variante.id).json(variante);
});

router.put('/:id', ...soloAdministrador, async (req, res) => {
    const body = req.body ?? {};
    if (Object.hasOwn(body, 'stock')) throw new AppError(400, 'El stock se ajusta mediante Sales');
    const resultado = await pool.query(
        `UPDATE variantes_producto SET talla = $1, color = $2, sku = $3
         WHERE producto_id = $4 AND id = $5 AND activo RETURNING *`,
        [...datosVariante(body), req.params.productoId, req.params.id]
    );
    const variante = verificarEncontrada(resultado);
    await avisarInventarioDisponible();
    res.json(variante);
});

router.delete('/:id', ...soloAdministrador, async (req, res) => {
    const resultado = await pool.query(
        'UPDATE variantes_producto SET activo = FALSE WHERE producto_id = $1 AND id = $2 AND activo RETURNING id',
        [req.params.productoId, req.params.id]
    );
    verificarEncontrada(resultado);
    await avisarInventarioDisponible();
    res.sendStatus(204);
});

module.exports = router;
