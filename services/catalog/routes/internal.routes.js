// Rutas internas de Catalog para otros servicios (no pasan por el Gateway).
const express = require('express');
const { pool } = require('../config/db');
const { AppError } = require('../lib/http-errors');
const { soloInterno } = require('../lib/internal');

const router = express.Router();
router.use(soloInterno);

// GET /internal/variantes?ids=1,2,3
// → [{ id, producto_id, nombre, precio, talla, color, activo }]
// Sales lo usa para calcular totales con precios vigentes y para nombrar el inventario.
router.get('/variantes', async (req, res) => {
    const texto = req.query.ids;
    if (typeof texto !== 'string' || !/^\d+(,\d+){0,499}$/.test(texto)) {
        throw new AppError(400, 'Lista de variantes inválida');
    }
    const ids = [...new Set(texto.split(',').map(Number))];
    if (!ids.every((id) => id > 0 && id <= 2147483647)) throw new AppError(400, 'Lista de variantes inválida');

    const resultado = await pool.query(
        `SELECT v.id, v.producto_id, p.nombre, p.precio, v.talla, v.color, (p.activo AND v.activo AND NOT p.inventario_pendiente AND NOT v.inventario_pendiente) AS activo
         FROM variantes_producto v
         INNER JOIN productos p ON p.id = v.producto_id
         WHERE v.id = ANY($1::integer[])
         ORDER BY v.id`,
        [ids]
    );
    res.json(resultado.rows);
});

module.exports = router;
