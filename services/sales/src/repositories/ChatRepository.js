// Conversaciones entre cada cliente y la tienda (tabla mensajes).
const COLUMNAS = 'id, usuario_id, autor, texto, creado_en, leido_en';

class ChatRepository {
    constructor({ pool }) {
        this.pool = pool;
    }

    // Los últimos mensajes de un cliente, en orden de lectura.
    async mensajes(usuarioId, limite, db = this.pool) {
        const { rows } = await db.query(
            `SELECT ${COLUMNAS} FROM mensajes WHERE usuario_id = $1 ORDER BY id DESC LIMIT $2`,
            [usuarioId, limite]
        );
        return rows.reverse();
    }

    // Último mensaje de cada cliente, su nombre y cuántos de sus mensajes faltan por leer.
    async conversaciones(limite, db = this.pool) {
        const { rows } = await db.query(
            `SELECT u.usuario_id, u.autor, u.texto, u.creado_en, u.leido_en,
                    (SELECT m.nombre_cliente FROM mensajes m
                     WHERE m.usuario_id = u.usuario_id AND m.nombre_cliente IS NOT NULL ORDER BY m.id DESC LIMIT 1) AS nombre_cliente,
                    (SELECT COUNT(*)::int FROM mensajes m
                     WHERE m.usuario_id = u.usuario_id AND m.autor = 'cliente' AND m.leido_en IS NULL) AS sin_leer
             FROM (SELECT DISTINCT ON (usuario_id) * FROM mensajes ORDER BY usuario_id, id DESC) u
             ORDER BY u.id DESC LIMIT $1`,
            [limite]
        );
        return rows;
    }

    async crear({ usuarioId, autor, texto, nombreCliente = null }, db) {
        const { rows } = await db.query(
            `INSERT INTO mensajes (usuario_id, autor, texto, nombre_cliente) VALUES ($1, $2, $3, $4)
             RETURNING ${COLUMNAS}`,
            [usuarioId, autor, texto, nombreCliente]
        );
        return rows[0];
    }

    // Hasta un id: lo que llega mientras se lee sigue pendiente. Devuelve cuántos cambiaron.
    async marcarLeidos({ usuarioId, autor, hastaId }, db) {
        const { rowCount } = await db.query(
            'UPDATE mensajes SET leido_en = NOW() WHERE usuario_id = $1 AND autor = $2 AND id <= $3 AND leido_en IS NULL',
            [usuarioId, autor, hastaId]
        );
        return rowCount;
    }
}

module.exports = { ChatRepository };
