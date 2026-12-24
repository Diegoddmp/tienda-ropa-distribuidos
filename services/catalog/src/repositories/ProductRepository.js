// Acceso a datos de la tabla productos.
// Cada método acepta `db`: el pool para lecturas sueltas o el cliente de una transacción.

class ProductRepository {
    constructor({ pool }) {
        this.pool = pool;
    }

    // Catálogo público: productos activos con sus variantes visibles (sin stock: vive en Sales).
    async listarPublicos(db = this.pool) {
        const { rows } = await db.query(`
        SELECT
            p.id,
            p.categoria_id,
            p.nombre,
            p.descripcion,
            p.precio,
            p.imagen_url,
            p.publico,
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
                    WHERE v.producto_id = p.id AND v.activo AND NOT v.inventario_pendiente
                ),
                '[]'::json
            ) AS variantes
        FROM productos p
        JOIN categorias c
            ON p.categoria_id = c.id
        WHERE p.activo = TRUE AND NOT p.inventario_pendiente
        ORDER BY p.id
    `);
        return rows;
    }

    // Listado administrativo: conserva los registros desactivados y en sincronización.
    async listarAdministracion(db = this.pool) {
        const { rows } = await db.query(
            `SELECT p.id, p.categoria_id, p.nombre, p.descripcion, p.precio, p.imagen_url, p.publico,
                p.activo, p.inventario_pendiente, c.nombre AS categoria,
                COALESCE(v.variantes, '[]'::json) AS variantes
         FROM productos p
         JOIN categorias c ON c.id = p.categoria_id
         LEFT JOIN LATERAL (
             SELECT json_agg(json_build_object(
                 'id', id, 'talla', talla, 'color', color, 'sku', sku,
                 'activo', activo, 'inventario_pendiente', inventario_pendiente
             ) ORDER BY id) AS variantes
             FROM variantes_producto WHERE producto_id = p.id
         ) v ON TRUE
         ORDER BY p.activo DESC, p.nombre, p.id`
        );
        return rows;
    }

    async obtenerPublico(id, db = this.pool) {
        const { rows } = await db.query(
            `SELECT * FROM productos
         WHERE id = $1 AND activo = TRUE AND NOT inventario_pendiente`,
            [id]
        );
        return rows[0] || null;
    }

    async existeVisible(id, db = this.pool) {
        const { rowCount } = await db.query(
            'SELECT 1 FROM productos WHERE id = $1 AND activo AND NOT inventario_pendiente', [id]
        );
        return rowCount > 0;
    }

    // Bloquea el producto visible (FOR UPDATE) dentro de una transacción.
    async bloquearVisible(id, db) {
        const { rowCount } = await db.query(
            'SELECT id FROM productos WHERE id = $1 AND activo AND NOT inventario_pendiente FOR UPDATE', [id]
        );
        return rowCount > 0;
    }

    // El producto nace con inventario pendiente: no se vende hasta que Sales confirme su stock.
    async crear({ categoriaId, nombre, descripcion, precio, imagenUrl, publico = 'unisex' }, db = this.pool) {
        const { rows } = await db.query(
            `INSERT INTO productos
             (categoria_id, nombre, descripcion, precio, imagen_url, publico, inventario_pendiente)
             VALUES ($1, $2, $3, $4, $5, $6, TRUE)
             RETURNING *`,
            [categoriaId, nombre, descripcion, precio, imagenUrl, publico]
        );
        return rows[0];
    }

    async actualizar(id, { categoriaId, nombre, descripcion, precio, imagenUrl, publico = 'unisex' }, db = this.pool) {
        const { rows } = await db.query(
            `UPDATE productos SET
            categoria_id = $1,
            nombre = $2,
            descripcion = $3,
            precio = $4,
            imagen_url = $5,
            publico = $6
         WHERE id = $7 AND activo = TRUE
         RETURNING *`,
            [categoriaId, nombre, descripcion, precio, imagenUrl, publico, id]
        );
        return rows[0] || null;
    }

    // Eliminación lógica.
    async desactivar(id, db = this.pool) {
        const { rows } = await db.query(
            `UPDATE productos
         SET activo = FALSE
         WHERE id = $1 AND activo = TRUE
         RETURNING id, nombre`,
            [id]
        );
        return rows[0] || null;
    }

    async habilitarInventario(id, db = this.pool) {
        await db.query('UPDATE productos SET inventario_pendiente = FALSE WHERE id = $1', [id]);
    }

    // Sin caché no hay nada que invalidar; el decorador con caché sí lo implementa.
    async invalidar() {}
}

module.exports = { ProductRepository };
