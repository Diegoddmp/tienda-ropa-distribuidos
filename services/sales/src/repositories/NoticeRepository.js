// Avisos (tabla notificaciones). usuario_id nulo = para la administración.
const VISIBLES = '(n.usuario_id = $1 OR ($2::boolean AND n.usuario_id IS NULL))';

class NoticeRepository {
    constructor({ pool }) {
        this.pool = pool;
    }

    async crear({ tipo, mensaje, pedidoId = null, usuarioId = null, clienteId = null }, db) {
        const { rows } = await db.query(
            `INSERT INTO notificaciones (usuario_id, pedido_id, tipo, mensaje, cliente_id)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id, usuario_id, pedido_id, cliente_id, tipo, mensaje, leida, creado_en`,
            [usuarioId, pedidoId, tipo, mensaje, clienteId]
        );
        return rows[0];
    }

    async crearVarios(avisos, db) {
        const guardados = [];
        for (const aviso of avisos) guardados.push(await this.crear(aviso, db));
        return guardados;
    }

    async listar({ usuarioId, administracion, limite }, db = this.pool) {
        const { rows } = await db.query(
            `SELECT n.id, n.usuario_id, n.pedido_id, n.cliente_id, n.tipo, n.mensaje, n.leida, n.creado_en
             FROM notificaciones n
             WHERE ${VISIBLES} ORDER BY n.id DESC LIMIT $3`,
            [usuarioId, administracion, limite]
        );
        return rows;
    }

    async contarSinLeer({ usuarioId, administracion }, db = this.pool) {
        const { rows } = await db.query(
            `SELECT COUNT(*)::int AS total FROM notificaciones n WHERE ${VISIBLES} AND NOT n.leida`,
            [usuarioId, administracion]
        );
        return rows[0].total;
    }

    // Avisos de la conversación de un cliente: los suyos (`usuarioId`) o los de la administración (null).
    async marcarChatLeido({ clienteId, usuarioId }, db = this.pool) {
        await db.query(
            `UPDATE notificaciones SET leida = TRUE
             WHERE cliente_id = $1 AND usuario_id IS NOT DISTINCT FROM $2::bigint AND NOT leida
               AND tipo IN ('mensaje_pedido', 'emergencia', 'mensaje_tienda')`,
            [clienteId, usuarioId]
        );
    }

    // Hasta un id: un aviso que llega mientras se abre la lista sigue sin leer.
    async marcarLeidos({ usuarioId, administracion, hastaId }, db = this.pool) {
        await db.query(
            `UPDATE notificaciones n SET leida = TRUE WHERE ${VISIBLES} AND NOT n.leida AND n.id <= $3`,
            [usuarioId, administracion, hastaId]
        );
    }
}

module.exports = { NoticeRepository };
