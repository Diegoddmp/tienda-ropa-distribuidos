// Acceso a datos del inventario (tablas inventario y movimientos_inventario).
// Cada método acepta `db`: el pool para lecturas sueltas o el cliente de una transacción.

class InventoryRepository {
    constructor({ pool }) {
        this.pool = pool;
    }

    async listar(db = this.pool) {
        const { rows } = await db.query('SELECT variante_id, stock FROM inventario ORDER BY variante_id');
        return rows;
    }

    async listarPorProducto(productoId, db = this.pool) {
        const { rows } = await db.query(
            'SELECT variante_id, stock FROM inventario WHERE producto_id = $1 ORDER BY variante_id',
            [productoId]
        );
        return rows;
    }

    async stockDeVariantes(ids, db = this.pool) {
        const { rows } = await db.query(
            'SELECT variante_id, stock FROM inventario WHERE variante_id = ANY($1::integer[])',
            [ids]
        );
        return rows;
    }

    // Bloquea (FOR UPDATE) en orden de id para evitar interbloqueos. Devuelve Map variante_id → stock.
    async bloquearStock(ids, db) {
        const { rows } = await db.query(
            `SELECT variante_id, stock
             FROM inventario
             WHERE variante_id = ANY($1::integer[])
             ORDER BY variante_id
             FOR UPDATE`,
            [ids]
        );
        return new Map(rows.map((fila) => [fila.variante_id, fila.stock]));
    }

    async bloquearVariante(varianteId, db) {
        const { rows } = await db.query(
            `SELECT variante_id, producto_id, stock
             FROM inventario
             WHERE variante_id = $1
             FOR UPDATE`,
            [varianteId]
        );
        return rows[0] || null;
    }

    async actualizarStock(varianteId, stock, db) {
        await db.query(
            'UPDATE inventario SET stock = $1, actualizado_en = NOW() WHERE variante_id = $2',
            [stock, varianteId]
        );
    }

    async ajustarStock(varianteId, stock, db) {
        const { rows } = await db.query(
            `UPDATE inventario
             SET stock = $1, actualizado_en = NOW()
             WHERE variante_id = $2
             RETURNING variante_id AS id, producto_id, stock`,
            [stock, varianteId]
        );
        return rows[0];
    }

    // Devuelve el stock de una variante; si la fila no existe (dato histórico) la crea.
    // producto_id 0 marca que el producto se completa luego desde Catalog.
    async reponerStock(varianteId, stockNuevo, db) {
        await db.query(
            `INSERT INTO inventario (variante_id, producto_id, stock)
             VALUES ($1, 0, $2)
             ON CONFLICT (variante_id) DO UPDATE SET stock = EXCLUDED.stock, actualizado_en = NOW()`,
            [varianteId, stockNuevo]
        );
    }

    // Idempotente: devuelve true si se creó, false si la variante ya tenía inventario.
    async crearSiNoExiste({ variante_id, producto_id, stock }, db) {
        const { rowCount } = await db.query(
            `INSERT INTO inventario (variante_id, producto_id, stock)
             VALUES ($1, $2, $3)
             ON CONFLICT (variante_id) DO NOTHING
             RETURNING variante_id`,
            [variante_id, producto_id, stock]
        );
        return rowCount > 0;
    }

    async productoDeVariante(varianteId, db = this.pool) {
        const { rows } = await db.query('SELECT producto_id FROM inventario WHERE variante_id = $1', [varianteId]);
        return rows[0]?.producto_id;
    }

    // ---------- movimientos_inventario (trazabilidad) ----------

    async registrarSalidaPorVenta({ varianteId, pedidoId, cantidad, stockAnterior, stockNuevo, usuarioId }, db) {
        await db.query(
            `INSERT INTO movimientos_inventario
             (variante_id, pedido_id, tipo, cantidad_delta, stock_anterior, stock_nuevo, motivo, usuario_id)
             VALUES ($1, $2, 'SALIDA', $3, $4, $5, $6, $7)`,
            [varianteId, pedidoId, -cantidad, stockAnterior, stockNuevo, 'Venta de producto', usuarioId]
        );
    }

    async registrarAjuste({ varianteId, diferencia, stockAnterior, stockNuevo, motivo, usuarioId }, db) {
        await db.query(
            `INSERT INTO movimientos_inventario
             (variante_id, tipo, cantidad_delta,
              stock_anterior, stock_nuevo, motivo, usuario_id)
             VALUES ($1, 'AJUSTE', $2, $3, $4, $5, $6)`,
            [varianteId, diferencia, stockAnterior, stockNuevo, motivo, usuarioId]
        );
    }

    async registrarDevolucion({ varianteId, pedidoId, usuarioId, cantidad, stockAnterior, stockNuevo }, db) {
        await db.query(
            `INSERT INTO movimientos_inventario
             (variante_id, pedido_id, usuario_id, tipo,
              cantidad_delta, stock_anterior, stock_nuevo, motivo)
             VALUES ($1, $2, $3, 'DEVOLUCION', $4, $5, $6, $7)`,
            [varianteId, pedidoId, usuarioId, cantidad, stockAnterior, stockNuevo, 'Devolución por cancelación del pedido']
        );
    }

    async registrarIngresoInicial({ varianteId, stock, usuarioId }, db) {
        await db.query(
            `INSERT INTO movimientos_inventario
             (variante_id, tipo, cantidad_delta, stock_anterior, stock_nuevo, motivo, usuario_id)
             VALUES ($1, 'INGRESO', $2, 0, $2, 'Stock inicial del producto', $3)`,
            [varianteId, stock, usuarioId ?? null]
        );
    }
}

module.exports = { InventoryRepository };
