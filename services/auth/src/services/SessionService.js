// Casos de uso de la sesión vigente: cerrar sesión (revocar el token) y consultar el usuario.
// /api/auth/me es la fuente de la verdad que usan los demás servicios (SessionChecker).
const { AppError } = require('@tienda/shared');
const { usuarioPublico } = require('../domain/user');

class SessionService {
    constructor({ revokedSessionRepository, userRepository }) {
        this.revocadas = revokedSessionRepository;
        this.users = userRepository;
    }

    // usuarioToken: { id, rol, jti, exp } ya verificado por el middleware.
    async cerrar(usuarioToken) {
        await this.revocadas.purgarVencidas();
        await this.revocadas.revocar(usuarioToken.jti, usuarioToken.exp);
    }

    async usuarioActual(usuarioToken) {
        if (await this.revocadas.estaRevocada(usuarioToken.jti)) throw new AppError(401, 'La sesión fue cerrada');
        const usuario = await this.users.buscarPorId(usuarioToken.id);
        if (!usuario || !usuario.activo) throw new AppError(401, 'La cuenta ya no está disponible');
        return usuarioPublico(usuario);
    }
}

module.exports = { SessionService };
