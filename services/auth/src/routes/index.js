// Mapa de rutas de Auth: URL → middleware → controlador.
// Aquí solo se declara QUÉ atiende cada ruta; la lógica vive en controllers/ y services/.
const express = require('express');

function createRoutes({ auth, authController, loginRateLimit }) {
    const { requerirAutenticacion } = auth;

    // /api/auth
    const autenticacion = express.Router();
    autenticacion.get('/health', authController.health);
    // Las respuestas con tokens o datos de cuenta no se guardan en cachés.
    autenticacion.use((_req, res, next) => {
        res.setHeader('Cache-Control', 'no-store');
        next();
    });
    autenticacion.post('/registro', authController.registrar);
    autenticacion.post('/login', loginRateLimit, authController.iniciarSesion);
    autenticacion.post('/google', authController.iniciarSesionGoogle);
    autenticacion.post('/logout', requerirAutenticacion, authController.cerrarSesion);
    autenticacion.get('/me', requerirAutenticacion, authController.usuarioActual);

    return { autenticacion };
}

module.exports = { createRoutes };
