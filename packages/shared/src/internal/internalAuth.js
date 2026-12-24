// Protección de las rutas /internal/* entre servicios.
// - No pasan por el Gateway: este solo enruta /api/* y /socket.io/.
// - Como segunda barrera, exigen X-Internal-Token (INTERNAL_TOKEN, mínimo 32 caracteres).
const { timingSafeEqual } = require('node:crypto');
const { AppError } = require('../errors/AppError');

function tokenInterno() {
    const token = process.env.INTERNAL_TOKEN;
    if (!token || token.length < 32) {
        throw new Error('INTERNAL_TOKEN no está configurado o tiene menos de 32 caracteres');
    }
    return token;
}

function iguales(a, b) {
    const x = Buffer.from(String(a));
    const y = Buffer.from(String(b));
    return x.length === y.length && timingSafeEqual(x, y);
}

function soloInterno(req, _res, next) {
    const recibido = req.headers['x-internal-token'];
    if (typeof recibido !== 'string' || !iguales(recibido, tokenInterno())) {
        return next(new AppError(403, 'Acceso interno no autorizado'));
    }
    next();
}

module.exports = { soloInterno, tokenInterno };
