// Acceso a datos de la tabla variantes_producto.
// Cada método acepta `db`: el pool para lecturas sueltas o el cliente de una transacción.

class VariantRepository {
    constructor({ pool }) {
        this.pool = pool;
    }

    // Variantes visibles de un producto; con `id` filtra una sola.
    async listarVisibles(productoId, id = null, db = this.pool) {
        const { rows } = await db.query(
            `SELECT id, producto_id, talla, color, sku FROM variantes_producto
         WHERE producto_id = $1 AND ($2::integer IS NULL OR id = $2) AND activo AND NOT inventario_pendiente ORDER BY id`,
            [productoId, id]
        );
        return rows;
    }

    // Datos que Sales necesita: nombre y precio vigentes y si la variante se puede vender.
    async datosInternos(ids, db = this.pool) {
        const { rows } = await db.query(
            `SELECT v.id, v.producto_id, p.nombre, p.precio, v.talla, v.color, (p.activo AND v.activo AND NOT p.inventario_pendiente AND NOT v.inventario_pendiente) AS activo
         FROM variantes_producto v
         INNER JOIN productos p ON p.id = v.producto_id
         WHERE v.id = ANY($1::integer[])
         ORDER BY v.id`,
            [ids]
        );
        return rows;
    }

    // Variante inicial de un producto nuevo (sin SKU).
    async crearInicial({ productoId, talla, color }, db = this.pool) {
        const { rows } = await db.query(
            `INSERT INTO variantes_producto
                 (producto_id, talla, color, inventario_pendiente)
                 VALUES ($1, $2, $3, TRUE)
                 RETURNING *`,
            [productoId, talla, color]
        );
        return rows[0];
    }

    // Variante agregada a un producto existente.
    async crear({ productoId, talla, color, sku }, db = this.pool) {
        const { rows } = await db.query(
            `INSERT INTO variantes_producto (talla, color, sku, producto_id, inventario_pendiente)
             VALUES ($1, $2, $3, $4, TRUE) RETURNING *`, [talla, color, sku, productoId]
        );
        return rows[0];
    }

    async actualizar(productoId, id, { talla, color, sku }, db = this.pool) {
        const { rows } = await db.query(
            `UPDATE variantes_producto SET talla = $1, color = $2, sku = $3
         WHERE producto_id = $4 AND id = $5 AND activo RETURNING *`,
            [talla, color, sku, productoId, id]
        );
        return rows[0] || null;
    }

    async desactivar(productoId, id, db = this.pool) {
        const { rows } = await db.query(
            'UPDATE variantes_producto SET activo = FALSE WHERE producto_id = $1 AND id = $2 AND activo RETURNING id',
            [productoId, id]
        );
        return rows[0] || null;
    }

    async habilitarInventario(ids, db = this.pool) {
        await db.query(
            'UPDATE variantes_producto SET inventario_pendiente = FALSE WHERE id = ANY($1::integer[])', [ids]
        );
    }

    // Sin caché no hay nada que invalidar; el decorador con caché sí lo implementa.
    async invalidar() {}
}

module.exports = { VariantRepository };
