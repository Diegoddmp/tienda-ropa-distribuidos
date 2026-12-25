const { permisosDeRol } = require('@tienda/shared');

// Adaptador HTTP de Auth: lee la petición, llama al caso de uso y arma la respuesta.
// No contiene reglas de negocio ni SQL.
class AuthController {
    constructor({ registrationService, loginService, googleLoginService, sessionService }) {
        this.registration = registrationService;
        this.login = loginService;
        this.google = googleLoginService;
        this.sessions = sessionService;
    }

    health = (_req, res) => {
        res.json({ status: 'ok' });
    };

    // POST /api/auth/registro: crea una cuenta de cliente
    registrar = async (req, res) => {
        const sesion = await this.registration.registrar(req.body ?? {});
        res.status(201).json({ mensaje: 'Cuenta creada correctamente', ...sesion });
    };

    // POST /api/auth/login: correo y contraseña → JWT
    iniciarSesion = async (req, res) => {
        const { correo, password } = req.body ?? {};
        const sesion = await this.login.iniciarSesion({ correo, password });
        res.status(200).json({ mensaje: 'Sesión iniciada', ...sesion });
    };

    // POST /api/auth/google: ID token de Google (OpenID Connect) → JWT propio
    iniciarSesionGoogle = async (req, res) => {
        const { creado, sesion } = await this.google.iniciarSesion(req.body?.credential);
        res.status(creado ? 201 : 200).json({ mensaje: 'Sesión iniciada con Google', ...sesion });
    };

    // POST /api/auth/logout: revoca el token actual
    cerrarSesion = async (req, res) => {
        await this.sessions.cerrar(req.usuario);
        res.sendStatus(204);
    };

    // GET /api/auth/me: datos vigentes del usuario del token y lo que puede hacer
    usuarioActual = async (req, res) => {
        const usuario = await this.sessions.usuarioActual(req.usuario);
        res.status(200).json({ usuario, permisos: permisosDeRol(usuario.rol) });
    };
}

module.exports = { AuthController };
