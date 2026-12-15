// Emisión de JWT. Solo el servicio Auth firma tokens.
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { EMISOR, AUDIENCIA, secretoJwt } = require('./auth');

function firmarToken(usuario) {
    return jwt.sign(
        { rol: usuario.rol, nombre: usuario.nombre },
        secretoJwt(),
        {
            algorithm: 'HS256',
            subject: String(usuario.id),
            issuer: EMISOR,
            audience: AUDIENCIA,
            jwtid: randomUUID(),
            expiresIn: process.env.JWT_EXPIRES_IN || '30m'
        }
    );
}

module.exports = { firmarToken };
