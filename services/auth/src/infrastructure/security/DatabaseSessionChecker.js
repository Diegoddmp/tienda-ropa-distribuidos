// Verificador de sesión para las rutas administrativas de Auth. Misma interfaz que SessionChecker,
// pero sin HTTP: Auth consulta su propia base. Confirma que la sesión no fue revocada, que la
// cuenta sigue activa y que el rol del token es el vigente (un administrador degradado pierde
// el acceso de inmediato, aunque su token no haya expirado).
const { AppError } = require('@tienda/shared');

class DatabaseSessionChecker {
    constructor({ sessionService }) {
        this.sessions = sessionService;
    }

    get habilitado() {
        return true;
    }

    async comprobar(_token, usuario) {
        const vigente = await this.sessions.usuarioActual(usuario);
        if (vigente.rol !== usuario.rol) throw new AppError(401, 'El usuario o sus permisos cambiaron');
    }
}

module.exports = { DatabaseSessionChecker };
