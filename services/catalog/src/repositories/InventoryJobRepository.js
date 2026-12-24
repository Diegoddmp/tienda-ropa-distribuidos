// Cola persistente de altas de inventario (tabla altas_inventario).
// Guarda en catalog_db, en la MISMA transacción que crea las variantes, el stock inicial que
// falta registrar en Sales; así la alta sobrevive a caídas de Sales o del propio Catalog.

class InventoryJobRepository {
    constructor({ pool }) {
        this.pool = pool;
    }

    async encolar({ productoId, variantes, usuarioId, habilitaProducto }, db = this.pool) {
        const { rows } = await db.query(
            'INSERT INTO altas_inventario (producto_id, variantes, usuario_id, habilita_producto) VALUES ($1, $2, $3, $4) RETURNING id',
            [productoId, JSON.stringify(variantes), usuarioId, habilitaProducto]
        );
        return rows[0].id;
    }

    // Toma (FOR UPDATE SKIP LOCKED) el siguiente trabajo vencido, o el indicado por `id`.
    async tomarSiguiente(id, db) {
        const { rows } = await db.query(
            `SELECT * FROM altas_inventario WHERE reintentar_en <= NOW()
             AND ($1::bigint IS NULL OR id = $1)
             ORDER BY reintentar_en, id LIMIT 1 FOR UPDATE SKIP LOCKED`, [id]
        );
        return rows[0] || null;
    }

    async existe(id, db = this.pool) {
        const { rowCount } = await db.query('SELECT 1 FROM altas_inventario WHERE id = $1', [id]);
        return rowCount > 0;
    }

    async eliminar(id, db = this.pool) {
        await db.query('DELETE FROM altas_inventario WHERE id = $1', [id]);
    }

    // Reprograma el reintento. Devuelve false si el trabajo ya no existe (se completó).
    async posponer(id, db = this.pool) {
        const { rowCount } = await db.query(
            "UPDATE altas_inventario SET reintentar_en = NOW() + INTERVAL '3 seconds' WHERE id = $1 RETURNING id",
            [id]
        );
        return rowCount > 0;
    }
}

module.exports = { InventoryJobRepository };
