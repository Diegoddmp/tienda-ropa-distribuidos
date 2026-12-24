// Emisión de JWT. Solo el servicio Auth firma tokens; la verificación es común
// (verificarToken de @tienda/shared) y la usan todos los servicios.
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { EMISOR, AUDIENCIA, secretoJwt } = require('@tienda/shared');

// Firma el token de sesión de un usuario { id, rol, nombre }.
// JWT_EXPIRES_IN se lee en cada firma (las pruebas lo cambian temporalmente).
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

// Adaptador inyectable: los servicios dependen de "un firmador", no de jsonwebtoken.
class JwtTokenSigner {
    firmar(usuario) {
        return firmarToken(usuario);
    }
}

module.exports = { JwtTokenSigner, firmarToken };
