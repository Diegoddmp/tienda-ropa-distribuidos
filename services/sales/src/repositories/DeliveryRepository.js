// Acceso a datos de la entrega de un pedido y de su chat.
const { destinoInicial } = require('../domain/delivery/reparto');

// La fecha como texto: así no cambia de día según la zona horaria.
const COLUMNAS = "*, to_char(fecha_entrega, 'YYYY-MM-DD') AS fecha_entrega";

class DeliveryRepository {
    constructor({ pool }) {
        this.pool = pool;
    }

    async buscar(pedidoId, db = this.pool) {
        const { rows } = await db.query(`SELECT ${COLUMNAS} FROM entregas WHERE pedido_id = $1`, [pedidoId]);
        return rows[0] || null;
    }

    // Dos consultas simultáneas no crean dos entregas.
    async crear({ pedidoId, origen, destino, direccion = null, referencia = null, tipoEnvio = 'hoy', fechaEntrega = null, elegido = false }, db = this.pool) {
        await db.query(
            `INSERT INTO entregas
             (pedido_id, origen_lat, origen_lng, destino_lat, destino_lng, direccion, referencia, tipo_envio, fecha_entrega, destino_elegido)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
             ON CONFLICT (pedido_id) DO NOTHING`,
            [pedidoId, origen.lat, origen.lng, destino.lat, destino.lng, direccion, referencia, tipoEnvio, fechaEntrega, elegido]
        );
    }

    // Los pedidos anteriores a la dirección obligatoria reciben un destino de ejemplo.
    async asegurar(pedidoId, tienda, db) {
        const existente = await this.buscar(pedidoId, db);
        if (existente) return existente;
        await this.crear({ pedidoId, origen: tienda, destino: destinoInicial(pedidoId, tienda) }, db);
        return this.buscar(pedidoId, db);
    }

    // Última dirección que usó el cliente, para proponerla en la siguiente compra.
    async anteriorDe(usuarioId, db = this.pool) {
        const { rows } = await db.query(
            `SELECT e.destino_lat AS lat, e.destino_lng AS lng, e.direccion, e.referencia, p.telefono_contacto AS telefono
             FROM entregas e JOIN pedidos p ON p.id = e.pedido_id
             WHERE p.usuario_id = $1 AND e.direccion IS NOT NULL ORDER BY p.id DESC LIMIT 1`,
            [usuarioId]
        );
        return rows[0] || null;
    }

    async cambiarDestino({ pedidoId, origen, destino, direccion, referencia, recargo, enCamino }, db) {
        const { rows } = await db.query(
            `UPDATE entregas
             SET origen_lat = $2, origen_lng = $3, destino_lat = $4, destino_lng = $5, referencia = $6,
                 recargo = recargo + $7, destino_elegido = TRUE, llego_en = NULL,
                 tramo_desde = CASE WHEN $8::boolean THEN clock_timestamp() END, direccion = $9
             WHERE pedido_id = $1
             RETURNING ${COLUMNAS}`,
            [pedidoId, origen.lat, origen.lng, destino.lat, destino.lng, referencia, recargo, enCamino, direccion]
        );
        await db.query('UPDATE pedidos SET direccion_entrega = $2 WHERE id = $1', [pedidoId, direccion]);
        return rows[0];
    }

    // Pedidos en camino cuya llegada aún no se avisó (con o sin fila de entrega).
    async enCaminoSinLlegar(limite = 200, db = this.pool) {
        const { rows } = await db.query(
            `SELECT p.id FROM pedidos p LEFT JOIN entregas e ON e.pedido_id = p.id
             WHERE p.estado = 'enviado' AND e.llego_en IS NULL AND (e.viaje_id IS NULL OR e.tramo_desde IS NOT NULL) ORDER BY p.actualizado_en LIMIT $1`,
            [limite]
        );
        return rows.map((fila) => fila.id);
    }

    // El repartidor lleva `segundos` en la puerta y nadie confirmó.
    async sinConfirmar(segundos, limite = 200, db = this.pool) {
        const { rows } = await db.query(
            `SELECT p.id FROM pedidos p JOIN entregas e ON e.pedido_id = p.id
             WHERE p.estado = 'enviado' AND e.llego_en <= NOW() - make_interval(secs => $1) ORDER BY e.llego_en LIMIT $2`,
            [segundos, limite]
        );
        return rows.map((fila) => fila.id);
    }

    async marcarLlegada(pedidoId, db) {
        await db.query('UPDATE entregas SET llego_en = NOW() WHERE pedido_id = $1', [pedidoId]);
    }

    // Los últimos mensajes entre personas, en orden de lectura. Los 'repartidor' son respuestas automáticas de versiones anteriores.
    async mensajes(pedidoId, limite, db = this.pool) {
        const { rows } = await db.query(
            `SELECT id, pedido_id, autor, texto, creado_en, leido_en FROM mensajes_pedido
             WHERE pedido_id = $1 AND autor <> 'repartidor' ORDER BY id DESC LIMIT $2`,
            [pedidoId, limite]
        );
        return rows.reverse();
    }

    // Último mensaje de cada pedido y cuántos del cliente faltan por leer.
    async conversaciones(limite, db = this.pool) {
        const { rows } = await db.query(
            `SELECT p.id AS pedido_id, p.nombre_cliente, p.estado, u.autor, u.texto, u.creado_en,
                    (SELECT COUNT(*)::int FROM mensajes_pedido m
                     WHERE m.pedido_id = p.id AND m.autor = 'cliente' AND m.leido_en IS NULL) AS sin_leer
             FROM (SELECT DISTINCT ON (pedido_id) * FROM mensajes_pedido
                   WHERE autor <> 'repartidor' ORDER BY pedido_id, id DESC) u
             JOIN pedidos p ON p.id = u.pedido_id ORDER BY u.id DESC LIMIT $1`,
            [limite]
        );
        return rows;
    }

    // Hasta un id: lo que llega mientras se lee sigue pendiente. Devuelve cuántos cambiaron.
    async marcarMensajesLeidos({ pedidoId, autor, hastaId }, db) {
        const { rowCount } = await db.query(
            'UPDATE mensajes_pedido SET leido_en = NOW() WHERE pedido_id = $1 AND autor = $2 AND id <= $3 AND leido_en IS NULL',
            [pedidoId, autor, hastaId]
        );
        return rowCount;
    }

    async crearMensaje({ pedidoId, autor, texto }, db) {
        const { rows } = await db.query(
            `INSERT INTO mensajes_pedido (pedido_id, autor, texto) VALUES ($1, $2, $3)
             RETURNING id, pedido_id, autor, texto, creado_en, leido_en`,
            [pedidoId, autor, texto]
        );
        return rows[0];
    }
}

module.exports = { DeliveryRepository };
