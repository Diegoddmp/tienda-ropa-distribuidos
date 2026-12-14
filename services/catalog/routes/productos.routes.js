
const express = require('express');
const router = express.Router();
const { soloAdministrador } = require('../lib/auth');
const { pool } = require('../config/db');
const { AppError } = require('../lib/http-errors');
const { rollback } = require('../lib/rollback');
const { logger } = require('../lib/logger');
const { stockDeVariantes, registrarStockInicial } = require('../lib/inventario');

// Validar identificadores
function idValido(id) {
    return /^\d+$/.test(String(id)) && Number(id) > 0 && Number(id) <= 2147483647;
}

// Validar datos de un producto
function validarProducto(datos) {
    if (!idValido(datos.categoria_id)) {
        return 'La categoría es inválida';
    }

    if (typeof datos.nombre !== 'string' ||
        datos.nombre.trim() === '') {
        return 'El nombre es obligatorio';
    }

    if ([...datos.nombre.trim()].length > 120) {
        return 'El nombre no puede superar 120 caracteres';
    }

    if (datos.descripcion != null &&
        (typeof datos.descripcion !== 'string' || [...datos.descripcion].length > 1000)) {
        return 'La descripción debe ser un texto de hasta 1000 caracteres';
    }
    if (datos.imagen_url != null &&
        (typeof datos.imagen_url !== 'string' || [...datos.imagen_url].length > 800)) {
        return 'La URL de imagen debe ser un texto de hasta 800 caracteres';
    }
    if ((typeof datos.precio !== 'number' && typeof datos.precio !== 'string') ||
        !Number.isFinite(Number(datos.precio)) ||
        Number(datos.precio) <= 0) {
        return 'El precio debe ser mayor a cero';
    }

    if (Number(datos.precio) < 0.005 || Number(datos.precio) >= 99999999.995) {
        return 'El precio está fuera del rango permitido';
    }

    return null;
}

// GET: Listar productos disponibles
router.get('/', async (req, res) => {
    const resultado = await pool.query(`
        SELECT
            p.id,
            p.categoria_id,
            p.nombre,
            p.descripcion,
            p.precio,
            p.imagen_url,
            c.nombre AS categoria,
            COALESCE(
                (
                    SELECT json_agg(
                        json_build_object(
                            'id', v.id,
                            'talla', v.talla,
                            'color', v.color
                        ) ORDER BY v.id
                    )
                    FROM variantes_producto v
                    WHERE v.producto_id = p.id
                ),
                '[]'::json
            ) AS variantes
        FROM productos p
        JOIN categorias c
            ON p.categoria_id = c.id
        WHERE p.activo = TRUE
        ORDER BY p.id
    `);

    // El stock vive en Sales. Si Sales no responde, el catálogo se muestra igual con stock null
    // y el encabezado X-Stock-Disponible: false para que la tienda lo indique.
    const ids = resultado.rows.flatMap((p) => p.variantes.map((v) => v.id));
    const stock = await stockDeVariantes(ids);
    res.setHeader('X-Stock-Disponible', stock ? 'true' : 'false');
    for (const producto of resultado.rows) {
        for (const variante of producto.variantes) {
            variante.stock = stock ? (stock.get(variante.id) ?? 0) : null;
        }
    }

    res.status(200).json(resultado.rows);
});

// GET: Buscar un producto por ID
router.get('/:id', async (req, res) => {
    if (!idValido(req.params.id)) {
        throw new AppError(400, 'ID inválido');
    }

    const resultado = await pool.query(
        `SELECT * FROM productos
         WHERE id = $1 AND activo = TRUE`,
        [req.params.id]
    );

    if (resultado.rows.length === 0) {
        throw new AppError(404, 'Producto no encontrado');
    }

    res.status(200).json(resultado.rows[0]);
});

// POST: Registrar producto con sus variantes
router.post('/', ...soloAdministrador, async (req, res) => {
    res.locals.transaction = 'create_product';
    let cliente;
    let confirmado = false;
    let errorConexion;

    try {
        const {
            categoria_id,
            nombre,
            descripcion,
            precio,
            imagen_url,
            variantes
        } = (req.body ?? {});

        const error = validarProducto((req.body ?? {}));

        if (error) {
            throw new AppError(400, error);
        }

        if (!Array.isArray(variantes) ||
            variantes.length === 0) {
            throw new AppError(400, 'Debe incluir al menos una variante');
        }

        const tallas = ['XS', 'S', 'M', 'L', 'XL', 'UNICA'];
        const combinaciones = new Set();

        for (const v of variantes) {
            if (!v || !tallas.includes(v.talla) ||
                typeof v.color !== 'string' ||
                !v.color.trim() ||
                !Number.isInteger(v.stock) ||
                v.stock < 0 || v.stock > 2147483647) {
                throw new AppError(400, 'Variante inválida');
            }

            if ([...v.color.trim()].length > 50) {
                throw new AppError(400, 'El color no puede superar 50 caracteres');
            }

            const clave = `${v.talla}:${v.color.trim().toLowerCase()}`;

            if (combinaciones.has(clave)) {
                throw new AppError(400, 'Existen variantes repetidas');
            }

            combinaciones.add(clave);
        }

        cliente = await pool.connect();
        await cliente.query('BEGIN');

        const resultado = await cliente.query(
            `INSERT INTO productos
             (categoria_id, nombre, descripcion, precio, imagen_url)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING *`,
            [
                categoria_id,
                nombre.trim(),
                descripcion || '',
                precio,
                imagen_url || null
            ]
        );

        const producto = resultado.rows[0];
        const variantesCreadas = [];

        for (const v of variantes) {
            const resultadoVariante = await cliente.query(
                `INSERT INTO variantes_producto
                 (producto_id, talla, color)
                 VALUES ($1, $2, $3)
                 RETURNING *`,
                [producto.id, v.talla, v.color.trim()]
            );

            variantesCreadas.push({ ...resultadoVariante.rows[0], stock: v.stock });
        }

        // El stock inicial se registra en Sales ANTES del COMMIT de Catalog:
        // si Sales falla, se revierte el producto y no quedan variantes sin inventario.
        // Si Catalog fallara después, Sales solo conserva filas de ids que nunca se reutilizan.
        await registrarStockInicial(
            variantesCreadas.map((v) => ({ variante_id: v.id, producto_id: producto.id, stock: v.stock })),
            req.usuario.id
        );

        await cliente.query('COMMIT');
        confirmado = true;
        logger.info('Producto registrado', {
            type: 'business', event: 'product_created', productId: producto.id,
            variantCount: variantesCreadas.length, status: 201
        });

        res.status(201).json({
            mensaje: 'Producto registrado correctamente',
            producto,
            variantes: variantesCreadas
        });

    } catch (error) {
        if (cliente && !confirmado) errorConexion = await rollback(cliente, res.locals.transaction);
        throw error;
    } finally {
        if (cliente) cliente.release(errorConexion);
    }
});

// PUT: Modificar información general del producto
router.put('/:id', ...soloAdministrador, async (req, res) => {
    if (!idValido(req.params.id)) {
        throw new AppError(400, 'ID inválido');
    }

    const error = validarProducto((req.body ?? {}));

    if (error) {
        throw new AppError(400, error);
    }

    const {
        categoria_id,
        nombre,
        descripcion,
        precio,
        imagen_url
    } = (req.body ?? {});

    const resultado = await pool.query(
        `UPDATE productos SET
            categoria_id = $1,
            nombre = $2,
            descripcion = $3,
            precio = $4,
            imagen_url = $5
         WHERE id = $6 AND activo = TRUE
         RETURNING *`,
        [
            categoria_id,
            nombre.trim(),
            descripcion || '',
            precio,
            imagen_url || null,
            req.params.id
        ]
    );

    if (resultado.rowCount === 0) {
        throw new AppError(404, 'Producto no encontrado');
    }

    logger.info('Producto actualizado', {
        type: 'business', event: 'product_updated', productId: resultado.rows[0].id, status: 200
    });
    res.status(200).json({
        mensaje: 'Producto actualizado',
        producto: resultado.rows[0]
    });
});

// DELETE: Desactivar producto (eliminación lógica)
router.delete('/:id', ...soloAdministrador, async (req, res) => {
    if (!idValido(req.params.id)) {
        throw new AppError(400, 'ID inválido');
    }

    const resultado = await pool.query(
        `UPDATE productos
         SET activo = FALSE
         WHERE id = $1 AND activo = TRUE
         RETURNING id, nombre`,
        [req.params.id]
    );

    if (resultado.rowCount === 0) {
        throw new AppError(404, 'Producto no encontrado');
    }

    logger.info('Producto desactivado', {
        type: 'business', event: 'product_disabled', productId: resultado.rows[0].id, status: 200
    });
    res.status(200).json({
        mensaje: 'Producto desactivado correctamente',
        producto: resultado.rows[0]
    });
});

module.exports = router;
