// Acceso a datos de pagos simulados (tabla pagos).

class PaymentRepository {
    constructor({ pool }) {
        this.pool = pool;
    }

    async buscarPorClave(usuarioId, clave, db = this.pool) {
        const { rows } = await db.query(
            'SELECT * FROM pagos WHERE usuario_id = $1 AND clave_idempotencia = $2',
            [usuarioId, clave]
        );
        return rows[0] || null;
    }

    async buscarPorReferencia(referencia, db = this.pool) {
        const { rows } = await db.query('SELECT * FROM pagos WHERE referencia = $1', [referencia]);
        return rows[0] || null;
    }

    // usuarioId null → todos (administrador).
    async listar({ usuarioId = null } = {}, db = this.pool) {
        const filtrar = usuarioId !== null;
        const { rows } = await db.query(
            `SELECT * FROM pagos
         ${filtrar ? 'WHERE usuario_id = $1' : ''}
         ORDER BY id DESC
         LIMIT 200`,
            filtrar ? [usuarioId] : []
        );
        return rows;
    }

    // Registra un intento rechazado. Devuelve null si la clave ya existía.
    async registrarRechazo({ referencia, usuarioId, clave, monto, marca, ultimos4, motivo }, db = this.pool) {
        const { rows } = await db.query(
            `INSERT INTO pagos
             (referencia, usuario_id, clave_idempotencia, monto, metodo, marca, ultimos4, estado, motivo)
             VALUES ($1, $2, $3, $4, 'tarjeta_simulada', $5, $6, 'rechazado', $7)
             ON CONFLICT (usuario_id, clave_idempotencia) DO NOTHING
             RETURNING *`,
            [referencia, usuarioId, clave, monto, marca, ultimos4, motivo]
        );
        return rows[0] || null;
    }

    // Reserva la clave de idempotencia con un pago 'pendiente'. Devuelve el id o null si ya existía.
    // Si otra petición con la misma clave está en curso, PostgreSQL espera a que termine.
    async reservar({ referencia, usuarioId, clave, monto, marca, ultimos4 }, db) {
        const { rows } = await db.query(
            `INSERT INTO pagos
             (referencia, usuario_id, clave_idempotencia, monto, metodo, marca, ultimos4, estado)
             VALUES ($1, $2, $3, $4, 'tarjeta_simulada', $5, $6, 'pendiente')
             ON CONFLICT (usuario_id, clave_idempotencia) DO NOTHING
             RETURNING id`,
            [referencia, usuarioId, clave, monto, marca, ultimos4]
        );
        return rows[0]?.id ?? null;
    }

    async aprobar(pagoId, { pedidoId, motivo }, db) {
        const { rows } = await db.query(
            `UPDATE pagos
             SET estado = 'aprobado', pedido_id = $1, motivo = $2, actualizado_en = NOW()
             WHERE id = $3
             RETURNING *`,
            [pedidoId, motivo, pagoId]
        );
        return rows[0];
    }

    // Reembolso SIMULADO del pago aprobado de un pedido. Devuelve { referencia, estado } o null.
    async reembolsarDePedido(pedidoId, db) {
        const { rows } = await db.query(
            `UPDATE pagos
             SET estado = 'reembolsado', motivo = 'Reembolso simulado por cancelación del pedido', actualizado_en = NOW()
             WHERE pedido_id = $1 AND estado = 'aprobado'
             RETURNING referencia, estado`,
            [pedidoId]
        );
        return rows[0] || null;
    }
}

module.exports = { PaymentRepository };
