// Middlewares de autenticación y autorización por permiso (cadena de responsabilidad de Express).
// Se construyen con una fábrica para inyectar el verificador de sesión (inversión de dependencias).
const { AppError } = require('../errors/AppError');
const { tienePermiso } = require('./permissions');
const { verificarToken, leerToken } = require('./tokens');
const { SessionChecker } = require('./SessionChecker');

function createAuthMiddleware({ sessionChecker = new SessionChecker() } = {}) {
    // Exige un usuario autenticado y lo deja en req.usuario.
    async function requerirAutenticacion(req, _res, next) {
        const token = leerToken(req);
        if (!token) return next(new AppError(401));
        req.usuario = verificarToken(token);
        await sessionChecker.comprobar(token, req.usuario, req.id);
        next();
    }

    // Exige que req.usuario tenga el permiso indicado (ver permissions.js).
    function requerirPermiso(permiso) {
        return (req, _res, next) => {
            if (!req.usuario) return next(new AppError(401));
            if (!tienePermiso(req.usuario, permiso)) {
                return next(new AppError(403, 'No tiene permisos para esta operación'));
            }
            next();
        };
    }

    return {
        requerirAutenticacion,
        requerirPermiso,
        // Cadena completa para una ruta: router.post('/', ...conPermiso(PERMISOS.X), controlador)
        conPermiso: (permiso) => [requerirAutenticacion, requerirPermiso(permiso)],
        sessionChecker
    };
}

module.exports = { createAuthMiddleware };
