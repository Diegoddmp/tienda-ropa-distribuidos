// Tokens de prueba firmados con un secreto ficticio. Solo para la suite: no usar en producción.
process.env.JWT_SECRET ||= 'secreto-de-pruebas-que-no-se-usa-en-produccion-0123456789';
const { firmarToken } = require('../services/auth/src/infrastructure/security/JwtTokenSigner');

const tokens = {
    admin: firmarToken({ id: 1, rol: 'administrador', nombre: 'Admin de prueba' }),
    cliente: firmarToken({ id: 2, rol: 'cliente', nombre: 'Cliente de prueba' }),
    otroCliente: firmarToken({ id: 3, rol: 'cliente', nombre: 'Otro cliente' })
};

const authHeader = (rol) => (rol ? { Authorization: `Bearer ${tokens[rol]}` } : {});

module.exports = { tokens, authHeader };
