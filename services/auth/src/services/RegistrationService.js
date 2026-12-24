// Caso de uso: registro de una cuenta de cliente con correo y contraseña.
const { AppError } = require('@tienda/shared');
const { validarRegistro, datosRegistro } = require('../domain/registration');

class RegistrationService {
    constructor({ userRepository, passwordHasher, sessionIssuer, logger }) {
        this.users = userRepository;
        this.hasher = passwordHasher;
        this.sessions = sessionIssuer;
        this.logger = logger;
    }

    async registrar(body) {
        const error = validarRegistro(body);
        if (error) throw new AppError(400, error);

        const passwordHash = await this.hasher.hash(body.password);
        let usuario;
        try {
            usuario = await this.users.insertarCliente({ ...datosRegistro(body), passwordHash });
        } catch (errorBd) {
            if (errorBd.code === '23505') {
                throw new AppError(409, 'El correo ya está registrado', { action: 'Inicie sesión o use otro correo.' });
            }
            throw errorBd;
        }

        this.logger.info('Usuario registrado', { type: 'business', event: 'user_registered', status: 201 });
        return this.sessions.emitir(usuario);
    }
}

module.exports = { RegistrationService };
