// Sesiones cerradas (logout) en auth_db: se guarda el jti del token hasta que expira.
class RevokedSessionRepository {
    constructor({ pool }) {
        this.pool = pool;
    }

    // Borra las revocaciones de tokens que ya expiraron (no hace falta recordarlas).
    async purgarVencidas() {
        await this.pool.query('DELETE FROM sesiones_revocadas WHERE expira_en <= NOW()');
    }

    async revocar(jti, expiraEnSegundos) {
        await this.pool.query(
            'INSERT INTO sesiones_revocadas (id, expira_en) VALUES ($1, to_timestamp($2)) ON CONFLICT DO NOTHING',
            [jti, expiraEnSegundos]
        );
    }

    async estaRevocada(jti) {
        const resultado = await this.pool.query('SELECT 1 FROM sesiones_revocadas WHERE id = $1', [jti]);
        return Boolean(resultado.rowCount);
    }
}

module.exports = { RevokedSessionRepository };
