// Acceso a datos de pedidos (pedidos, detalle_pedido, historial_estado_pedido).

// Pago vigente del pedido (aprobado o reembolsado). Pedidos sin pago: 'sin_pago'.
const COLUMNAS_PAGO = `
    COALESCE(pg.estado, 'sin_pago') AS estado_pago,
    pg.referencia AS referencia_pago,
    pg.metodo AS metodo_pago,
    pg.marca AS marca_pago,
    pg.ultimos4 AS ultimos4_pago`;
const JOIN_PAGO = `
    LEFT JOIN LATERAL (
        SELECT estado, referencia, metodo, marca, ultimos4
        FROM pagos
        WHERE pagos.pedido_id = p.id AND pagos.estado IN ('aprobado', 'reembolsado')
        ORDER BY pagos.id DESC
        LIMIT 1
    ) pg ON TRUE`;

class OrderRepository {
    constructor({ pool }) {
        this.pool = pool;
    }

    // usuarioId null → todos los pedidos (administrador).
    async listar({ usuarioId = null } = {}, db = this.pool) {
        const filtrar = usuarioId !== null;
        const { rows } = await db.query(`
        SELECT
            p.id,
            p.usuario_id,
            p.nombre_cliente,
            p.total,
            p.estado,
            p.fecha_pedido,
            ${COLUMNAS_PAGO}
        FROM pedidos p
        ${JOIN_PAGO}
        ${filtrar ? 'WHERE p.usuario_id = $1' : ''}
        ORDER BY p.id DESC
    `, filtrar ? [usuarioId] : []);
        return rows;
    }

    async buscarConPago(id, db = this.pool) {
        const { rows } = await db.query(
            `SELECT p.*, ${COLUMNAS_PAGO}
             FROM pedidos p
             ${JOIN_PAGO}
             WHERE p.id = $1`,
            [id]
        );
        return rows[0] || null;
    }

    async buscar(id, db = this.pool) {
        const { rows } = await db.query('SELECT * FROM pedidos WHERE id = $1', [id]);
        return rows[0] || null;
    }

    async bloquear(id, db) {
        const { rows } = await db.query('SELECT * FROM pedidos WHERE id = $1 FOR UPDATE', [id]);
        return rows[0] || null;
    }

    // Pedidos pagados que llevan al menos `segundos` en ese estado, del más antiguo al más nuevo.
    async listosParaAvanzar({ estado, segundos, limite = 50 }, db = this.pool) {
        const { rows } = await db.query(
            `SELECT p.id FROM pedidos p
             WHERE p.estado = $1 AND p.actualizado_en <= NOW() - make_interval(secs => $2)
               AND EXISTS (SELECT 1 FROM pagos WHERE pagos.pedido_id = p.id AND pagos.estado = 'aprobado')
             ORDER BY p.id LIMIT $3`,
            [estado, segundos, limite]
        );
        return rows.map((fila) => fila.id);
    }

    async estadoDePago(id, db = this.pool) {
        const { rows } = await db.query(
            `SELECT ${COLUMNAS_PAGO} FROM pedidos p ${JOIN_PAGO} WHERE p.id = $1`,
            [id]
        );
        return rows[0] || {};
    }

    async detalles(pedidoId, db = this.pool) {
        const { rows } = await db.query(
            `SELECT id, variante_id, nombre_producto, talla, color, cantidad, precio_unitario
             FROM detalle_pedido
             WHERE pedido_id = $1
             ORDER BY id`,
            [pedidoId]
        );
        return rows;
    }

    // Cantidades por variante, para devolver stock al cancelar.
    async cantidadesPorVariante(pedidoId, db) {
        const { rows } = await db.query(
            `SELECT variante_id, SUM(cantidad)::integer AS cantidad
             FROM detalle_pedido
             WHERE pedido_id = $1
             GROUP BY variante_id
             ORDER BY variante_id`,
            [pedidoId]
        );
        return rows;
    }

    async crear({ nombre, total, usuarioId, telefono, direccion }, db) {
        const { rows } = await db.query(
            `INSERT INTO pedidos (nombre_cliente, total, estado, usuario_id, telefono_contacto, direccion_entrega)
             VALUES ($1, $2, 'pendiente', $3, $4, $5)
             RETURNING *`,
            [nombre, total, usuarioId, telefono, direccion]
        );
        return rows[0];
    }

    async agregarDetalle({ pedidoId, varianteId, cantidad, precio, nombre, talla, color }, db) {
        const { rows } = await db.query(
            `INSERT INTO detalle_pedido
             (pedido_id, variante_id, cantidad, precio_unitario, nombre_producto, talla, color)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING *`,
            [pedidoId, varianteId, cantidad, precio, nombre, talla, color]
        );
        return rows[0];
    }

    async cambiarEstado(id, estado, db) {
        const { rows } = await db.query(
            `UPDATE pedidos
             SET estado = $1, actualizado_en = NOW()
             WHERE id = $2
             RETURNING *`,
            [estado, id]
        );
        return rows[0];
    }

    async registrarHistorial({ pedidoId, estadoAnterior, estadoNuevo, usuarioId, observacion }, db) {
        await db.query(
            `INSERT INTO historial_estado_pedido
             (pedido_id, estado_anterior, estado_nuevo, cambiado_por, observacion)
             VALUES ($1, $2, $3, $4, $5)`,
            [pedidoId, estadoAnterior, estadoNuevo, usuarioId, observacion]
        );
    }
}

module.exports = { OrderRepository };
