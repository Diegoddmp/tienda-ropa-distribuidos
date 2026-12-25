// Registro de acciones administrativas en auth_db (tabla auditoria_eventos).
class AuditRepository {
    constructor({ pool }) {
        this.pool = pool;
    }

    // actorId: quién hizo el cambio. usuarioId: la cuenta modificada.
    async registrar({ actorId, accion, usuarioId, detalles }, db = this.pool) {
        await db.query(
            `INSERT INTO auditoria_eventos (usuario_id, accion, entidad, entidad_id, detalles)
             VALUES ($1, $2, 'usuario', $3, $4)`,
            [actorId, accion, usuarioId, JSON.stringify(detalles)]
        );
    }
}

module.exports = { AuditRepository };
