// Verificación de JWT compartida por Auth, Catalog y Sales.
// Cada servicio tiene su propia copia en lib/ para que su imagen de Docker sea independiente.
// Solo Auth firma tokens (ver lib/tokens.js); los demás servicios solo los verifican
// con el mismo JWT_SECRET, sin consultar a Auth en cada petición (autenticación sin estado).
const jwt = require('jsonwebtoken');
const { AppError } = require('./http-errors');

const ROLES = Object.freeze({ ADMIN: 'administrador', CLIENTE: 'cliente' });
const EMISOR = 'tienda-auth';

function secretoJwt() {
    const secreto = process.env.JWT_SECRET;
    if (!secreto || secreto.length < 32) {
        // Error de configuración: llega al cliente como 500 genérico, sin detalles.
        throw new Error('JWT_SECRET no está configurado o tiene menos de 32 caracteres');
    }
    return secreto;
}

// Devuelve { id, rol, nombre } o lanza AppError(401).
function verificarToken(token) {
    let payload;
    try {
        payload = jwt.verify(token, secretoJwt(), { algorithms: ['HS256'], issuer: EMISOR });
    } catch (error) {
        if (error.name === 'TokenExpiredError') {
            throw new AppError(401, 'La sesión expiró', { action: 'Inicie sesión nuevamente.' });
        }
        if (error.name === 'JsonWebTokenError' || error.name === 'NotBeforeError') {
            throw new AppError(401, 'El token de sesión no es válido', { action: 'Inicie sesión nuevamente.' });
        }
        throw error;
    }

    const id = Number(payload.sub);
    if (!Number.isSafeInteger(id) || id <= 0 || !Object.values(ROLES).includes(payload.rol)) {
        throw new AppError(401, 'El token de sesión no es válido', { action: 'Inicie sesión nuevamente.' });
    }
    return { id, rol: payload.rol, nombre: payload.nombre || '' };
}

// Lee "Authorization: Bearer <token>". Devuelve null si no hay encabezado.
function leerToken(req) {
    const encabezado = req.headers.authorization;
    if (!encabezado) return null;
    const [tipo, token, ...resto] = encabezado.trim().split(/\s+/);
    if (tipo.toLowerCase() !== 'bearer' || !token || resto.length) {
        throw new AppError(401, 'Formato de autorización inválido', {
            action: 'Envíe el encabezado Authorization: Bearer <token>.'
        });
    }
    return token;
}

// Exige un usuario autenticado y lo deja en req.usuario.
function requerirAutenticacion(req, _res, next) {
    const token = leerToken(req);
    if (!token) return next(new AppError(401));
    req.usuario = verificarToken(token);
    next();
}

// Exige que req.usuario tenga alguno de los roles indicados.
function requerirRol(...roles) {
    return (req, _res, next) => {
        if (!req.usuario) return next(new AppError(401));
        if (!roles.includes(req.usuario.rol)) {
            return next(new AppError(403, 'No tiene permisos para esta operación'));
        }
        next();
    };
}

const soloAdministrador = [requerirAutenticacion, requerirRol(ROLES.ADMIN)];

function esAdministrador(usuario) {
    return usuario?.rol === ROLES.ADMIN;
}

module.exports = {
    ROLES,
    EMISOR,
    secretoJwt,
    verificarToken,
    leerToken,
    requerirAutenticacion,
    requerirRol,
    soloAdministrador,
    esAdministrador
};
