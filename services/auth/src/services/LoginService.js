// Caso de uso: inicio de sesión con correo y contraseña → JWT.
const { AppError } = require('@tienda/shared');
const { normalizarCorreo } = require('../domain/registration');
const { passwordDeLoginUtilizable } = require('../domain/passwordPolicy');
const { tienePasswordLocal } = require('../domain/user');

const credencialesInvalidas = () => new AppError(401, 'Correo o contraseña incorrectos', {
    action: 'Verifique sus datos. Si se registró con Google, use «Continuar con Google».'
});

class LoginService {
    constructor({ userRepository, passwordHasher, sessionIssuer, logger }) {
        this.users = userRepository;
        this.hasher = passwordHasher;
        this.sessions = sessionIssuer;
        this.logger = logger;
    }

    async iniciarSesion({ correo: correoRecibido, password }) {
        const correo = normalizarCorreo(correoRecibido);
        if (!correo || !passwordDeLoginUtilizable(password)) {
            throw new AppError(400, 'Ingrese correo y contraseña');
        }

        const usuario = await this.users.buscarPorCorreo(correo);
        // Siempre se compara un hash (real o ficticio) para que el tiempo no revele si el correo existe.
        const conPassword = tienePasswordLocal(usuario);
        const coincide = await this.hasher.comparar(password, conPassword ? usuario.password_hash : this.hasher.hashFicticio);

        if (!usuario || !conPassword || !coincide) {
            this.logger.warn('Inicio de sesión rechazado', { type: 'security', event: 'login_failed', status: 401 });
            throw credencialesInvalidas();
        }
        if (!usuario.activo) throw new AppError(403, 'La cuenta está desactivada');

        this.logger.info('Inicio de sesión', { type: 'security', event: 'login_succeeded', status: 200 });
        return this.sessions.emitir(usuario);
    }
}

module.exports = { LoginService };
