// Emisión de JWT. Solo el servicio Auth firma tokens.
const jwt = require('jsonwebtoken');
const { EMISOR, secretoJwt } = require('./auth');

function firmarToken(usuario) {
    return jwt.sign(
        { rol: usuario.rol, nombre: usuario.nombre },
        secretoJwt(),
        {
            algorithm: 'HS256',
            subject: String(usuario.id),
            issuer: EMISOR,
            expiresIn: process.env.JWT_EXPIRES_IN || '2h'
        }
    );
}

module.exports = { firmarToken };
