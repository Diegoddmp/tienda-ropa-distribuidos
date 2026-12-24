// Caso de uso: inicio de sesión con Google (ID token de OpenID Connect) → JWT propio.
// La primera vez crea la cuenta de cliente sin contraseña local.
const { AppError } = require('@tienda/shared');
const { normalizarCorreo, texto } = require('../domain/registration');
const { SIN_PASSWORD_LOCAL } = require('../domain/user');

class GoogleLoginService {
    constructor({ googleVerifier, userRepository, sessionIssuer, logger }) {
        this.google = googleVerifier;
        this.users = userRepository;
        this.sessions = sessionIssuer;
        this.logger = logger;
    }

    // Devuelve { creado, sesion: { token, usuario } }.
    async iniciarSesion(credential) {
        if (typeof credential !== 'string' || !credential) {
            throw new AppError(400, 'Falta la credencial de Google');
        }

        const datos = await this.google.verificar(credential);
        const correo = normalizarCorreo(datos?.email);
        if (!correo || datos.email_verified !== true) {
            throw new AppError(401, 'La cuenta de Google no tiene un correo verificado');
        }

        let usuario = await this.users.buscarPorCorreo(correo);
        let creado = false;
        if (!usuario) {
            try {
                usuario = await this.users.insertarCliente({
                    nombre: texto(datos.given_name || datos.name || correo.split('@')[0]).slice(0, 100),
                    apellido: texto(datos.family_name).slice(0, 100),
                    correo,
                    passwordHash: SIN_PASSWORD_LOCAL
                });
                usuario.activo = true;
                creado = true;
            } catch (errorBd) {
                // Dos pestañas pudieron crear la misma cuenta a la vez: se usa la que ganó.
                if (errorBd.code !== '23505') throw errorBd;
                usuario = await this.users.buscarPorCorreo(correo);
            }
        }
        if (!usuario.activo) throw new AppError(403, 'La cuenta está desactivada');

        this.logger.info('Inicio de sesión con Google', { type: 'security', event: 'google_login_succeeded', status: creado ? 201 : 200 });
        return { creado, sesion: this.sessions.emitir(usuario) };
    }
}

module.exports = { GoogleLoginService };
