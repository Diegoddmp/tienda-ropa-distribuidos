const express = require('express');
const { pool } = require('../config/db');
const { soloAdministrador } = require('../lib/auth');
const { AppError } = require('../lib/http-errors');

const router = express.Router();

router.param('id', (_req, _res, next, id) => {
    if (!/^\d+$/.test(id) || Number(id) < 1 || Number(id) > 2147483647) throw new AppError(400, 'ID de categoría inválido');
    next();
});

function datosCategoria(body = {}) {
    const { nombre, descripcion = '' } = body;
    if (typeof nombre !== 'string' || !nombre.trim() || [...nombre.trim()].length > 80 ||
        typeof descripcion !== 'string' || [...descripcion].length > 1000) {
        throw new AppError(400, 'Nombre o descripción de categoría inválidos');
    }
    return [nombre.trim(), descripcion.trim()];
}

function categoriaEncontrada(resultado) {
    if (!resultado.rowCount) throw new AppError(404, 'Categoría no encontrada');
    return resultado.rows[0];
}

router.get('/', async (_req, res) => {
    const resultado = await pool.query('SELECT id, nombre, descripcion FROM categorias ORDER BY id');
    res.json(resultado.rows);
});

router.get('/:id', async (req, res) => {
    res.json(categoriaEncontrada(await pool.query('SELECT * FROM categorias WHERE id = $1', [req.params.id])));
});

router.post('/', ...soloAdministrador, async (req, res) => {
    const resultado = await pool.query(
        'INSERT INTO categorias (nombre, descripcion) VALUES ($1, $2) RETURNING *', datosCategoria(req.body ?? {})
    );
    res.status(201).location('/api/categorias/' + resultado.rows[0].id).json(resultado.rows[0]);
});

router.put('/:id', ...soloAdministrador, async (req, res) => {
    const resultado = await pool.query(
        'UPDATE categorias SET nombre = $1, descripcion = $2 WHERE id = $3 RETURNING *',
        [...datosCategoria(req.body ?? {}), req.params.id]
    );
    res.json(categoriaEncontrada(resultado));
});

router.delete('/:id', ...soloAdministrador, async (req, res) => {
    try {
        categoriaEncontrada(await pool.query('DELETE FROM categorias WHERE id = $1 RETURNING id', [req.params.id]));
    } catch (error) {
        if (error.code === '23503') throw new AppError(409, 'La categoría tiene productos asociados');
        throw error;
    }
    res.sendStatus(204);
});

module.exports = router;
