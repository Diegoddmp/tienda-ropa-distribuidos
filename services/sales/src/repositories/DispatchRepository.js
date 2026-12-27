// Acceso a datos de repartidores y viajes.
const { AppError } = require('@tienda/shared');

const PRENDAS = `
    (SELECT COALESCE(json_agg(json_build_object('nombre', d.nombre_producto, 'talla', d.talla, 'color', d.color, 'cantidad', d.cantidad) ORDER BY d.id), '[]')
     FROM detalle_pedido d WHERE d.pedido_id = p.id) AS prendas`;
const PARADAS = `
    SELECT e.*, to_char(e.fecha_entrega, 'YYYY-MM-DD') AS fecha_entrega,
           p.estado, p.nombre_cliente, p.telefono_contacto, p.usuario_id,
           p.actualizado_en AS estado_desde, ${PRENDAS}
    FROM entregas e JOIN pedidos p ON p.id = e.pedido_id`;

class DispatchRepository {
    constructor({ pool }) {
        this.pool = pool;
    }

    // Cada repartidor con su viaje activo (si tiene) y su historial resumido.
    async repartidores(db = this.pool) {
        const { rows } = await db.query(
            `SELECT r.id, r.nombre, r.vehiculo, r.placa, r.activo,
                    v.id AS viaje_id, v.estado AS viaje_estado, v.salio_en, v.regreso_lat, v.regreso_lng, v.regreso_desde,
                    COALESCE(h.ultimo, r.creado_en) AS disponible_desde,
                    COALESCE(h.viajes, 0) AS viajes, h.segundos_promedio,
                    (SELECT COUNT(*)::int FROM viajes x JOIN entregas e ON e.viaje_id = x.id JOIN pedidos p ON p.id = e.pedido_id
                     WHERE x.repartidor_id = r.id AND p.estado = 'entregado') AS entregas
             FROM repartidores r
             LEFT JOIN viajes v ON v.repartidor_id = r.id AND v.estado <> 'terminado'
             LEFT JOIN LATERAL (
                 SELECT COUNT(*)::int AS viajes, MAX(termino_en) AS ultimo,
                        ROUND(AVG(EXTRACT(EPOCH FROM termino_en - salio_en)))::int AS segundos_promedio
                 FROM viajes WHERE repartidor_id = r.id AND estado = 'terminado'
             ) h ON TRUE
             ORDER BY r.nombre, r.id`
        );
        return rows;
    }

    async bloquearRepartidor(id, db) {
        const { rows } = await db.query(
            `SELECT r.*, EXISTS (SELECT 1 FROM viajes WHERE repartidor_id = r.id AND estado <> 'terminado') AS ocupado
             FROM repartidores r WHERE r.id = $1 FOR UPDATE`,
            [id]
        );
        return rows[0] || null;
    }

    async guardarRepartidor({ id = null, nombre, vehiculo, placa, activo }, db = this.pool) {
        try {
            const { rows } = id === null
                ? await db.query('INSERT INTO repartidores (nombre, vehiculo, placa, activo) VALUES ($1, $2, $3, $4) RETURNING *', [nombre, vehiculo, placa, activo])
                : await db.query('UPDATE repartidores SET nombre = $1, vehiculo = $2, placa = $3, activo = $4 WHERE id = $5 RETURNING *', [nombre, vehiculo, placa, activo, id]);
            return rows[0] || null;
        } catch (error) {
            if (error.code === '23505') throw new AppError(409, 'Ya existe un repartidor con esa placa');
            throw error;
        }
    }

    // Pedidos que todavía están en la tienda, con sus prendas; los que salen primero arriba.
    async enTienda(db = this.pool) {
        const { rows } = await db.query(
            `SELECT p.id, p.estado, p.nombre_cliente, p.telefono_contacto, p.total, e.direccion, e.referencia, e.destino_lat, e.destino_lng,
                    COALESCE(e.tipo_envio, 'hoy') AS tipo_envio, to_char(e.fecha_entrega, 'YYYY-MM-DD') AS fecha_entrega,
                    ${PRENDAS}
             FROM pedidos p LEFT JOIN entregas e ON e.pedido_id = p.id
             WHERE p.estado IN ('pendiente', 'preparando') ORDER BY e.fecha_entrega NULLS FIRST, p.id`
        );
        return rows;
    }

    async crearViaje(repartidorId, db) {
        try {
            const { rows } = await db.query('INSERT INTO viajes (repartidor_id) VALUES ($1) RETURNING *', [repartidorId]);
            return rows[0];
        } catch (error) {
            // uq_viaje_activo: otra petición lo despachó al mismo tiempo.
            if (error.code === '23505') throw new AppError(409, 'El repartidor acaba de salir con otro reparto');
            throw error;
        }
    }

    async bloquearViaje(id, db) {
        const { rows } = await db.query(
            `SELECT v.*, r.nombre FROM viajes v JOIN repartidores r ON r.id = v.repartidor_id WHERE v.id = $1 FOR UPDATE OF v`, [id]
        );
        return rows[0] || null;
    }

    async asignar({ pedidoId, viajeId, orden, repartidor }, db) {
        await db.query(
            `UPDATE entregas SET viaje_id = $2, orden = $3, repartidor = $4, vehiculo = $5, placa = $6, tramo_desde = NULL, llego_en = NULL
             WHERE pedido_id = $1`,
            [pedidoId, viajeId, orden, repartidor.nombre, repartidor.vehiculo, repartidor.placa]
        );
    }

    // Viaje en curso del repartidor (bloqueado), para sumarle paradas.
    async viajeActivo(repartidorId, db) {
        const { rows } = await db.query(
            "SELECT * FROM viajes WHERE repartidor_id = $1 AND estado <> 'terminado' FOR UPDATE", [repartidorId]
        );
        return rows[0] || null;
    }

    // Nuevo turno de una parada que todavía no empieza (al recalcular la ruta).
    async reordenar(pedidoId, orden, db) {
        await db.query('UPDATE entregas SET orden = $2 WHERE pedido_id = $1', [pedidoId, orden]);
    }

    // El repartidor empieza a ir hacia esta parada desde `origen`.
    async iniciarTramo({ pedidoId, origen }, db) {
        const { rows } = await db.query(
            'UPDATE entregas SET origen_lat = $2, origen_lng = $3, tramo_desde = clock_timestamp() WHERE pedido_id = $1 RETURNING *',
            [pedidoId, origen.lat, origen.lng]
        );
        return rows[0];
    }

    async paradas(viajeId, { soloPendientes = false } = {}, db = this.pool) {
        const { rows } = await db.query(
            `${PARADAS} WHERE e.viaje_id = $1 ${soloPendientes ? "AND p.estado = 'enviado'" : ''} ORDER BY e.orden`, [viajeId]
        );
        return rows;
    }

    async iniciarRegreso(viajeId, origen, db) {
        await db.query(
            `UPDATE viajes SET estado = 'regresando', regreso_lat = $2, regreso_lng = $3, regreso_desde = clock_timestamp() WHERE id = $1`,
            [viajeId, origen.lat, origen.lng]
        );
    }

    async viajesRegresando(db = this.pool) {
        const { rows } = await db.query("SELECT id FROM viajes WHERE estado = 'regresando' ORDER BY id");
        return rows.map((fila) => fila.id);
    }

    async terminarViaje(viajeId, db) {
        await db.query("UPDATE viajes SET estado = 'terminado', termino_en = clock_timestamp() WHERE id = $1", [viajeId]);
    }
}

module.exports = { DispatchRepository };
