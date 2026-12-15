const jwt = require('jsonwebtoken');
const { AppError } = require('./http-errors');

const ROLES = Object.freeze({ ADMIN: 'administrador', CLIENTE: 'cliente' });
const EMISOR = 'tienda-auth';
const AUDIENCIA = 'tienda-api';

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
        payload = jwt.verify(token, secretoJwt(), { algorithms: ['HS256'], issuer: EMISOR, audience: AUDIENCIA });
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
    if (!Number.isSafeInteger(id) || id <= 0 || !Object.values(ROLES).includes(payload.rol) ||
        !Number.isSafeInteger(payload.exp) || typeof payload.jti !== 'string' || !/^[0-9a-f-]{36}$/i.test(payload.jti)) {
        throw new AppError(401, 'El token de sesión no es válido', { action: 'Inicie sesión nuevamente.' });
    }
    return { id, rol: payload.rol, nombre: payload.nombre || '', exp: payload.exp, jti: payload.jti };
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

// Auth confirma que la sesi?n sigue vigente. Las rutas p?blicas no llaman a Auth.
async function comprobarSesion(token, usuario, requestId) {
    const url = process.env.SESSION_AUTH_URL;
    if (!url) return;

    let respuesta;
    try {
        respuesta = await fetch(new URL('/api/auth/me', url), {
            redirect: 'error',
            headers: { Authorization: 'Bearer ' + token, ...(requestId ? { 'X-Request-ID': requestId } : {}) },
            signal: AbortSignal.timeout(1200)
        });
        if (respuesta.ok) {
            const { usuario: vigente } = await respuesta.json();
            if (vigente?.id !== usuario.id || vigente?.rol !== usuario.rol) {
                throw new AppError(401, 'El usuario o sus permisos cambiaron');
            }
        } else {
            await respuesta.body?.cancel();
        }
    } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError(503, 'No se pudo verificar la sesi?n');
    }
    if (respuesta.status === 401 || respuesta.status === 403) throw new AppError(401, 'La sesi?n ya no est? disponible');
    if (!respuesta.ok) throw new AppError(503, 'No se pudo verificar la sesi?n');
}

// Exige un usuario autenticado y lo deja en req.usuario.
async function requerirAutenticacion(req, _res, next) {
    const token = leerToken(req);
    if (!token) return next(new AppError(401));
    req.usuario = verificarToken(token);
    await comprobarSesion(token, req.usuario, req.id);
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
    AUDIENCIA,
    secretoJwt,
    verificarToken,
    comprobarSesion,
    leerToken,
    requerirAutenticacion,
    requerirRol,
    soloAdministrador,
    esAdministrador
};
