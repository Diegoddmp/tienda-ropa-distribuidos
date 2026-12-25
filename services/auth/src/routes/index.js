// Mapa de rutas de Auth: URL → middleware → controlador.
// Aquí solo se declara QUÉ atiende cada ruta; la lógica vive en controllers/ y services/.
const express = require('express');
const { PERMISOS } = require('@tienda/shared');

// Las respuestas con tokens o datos de cuenta no se guardan en cachés.
function sinCache(_req, res, next) {
    res.setHeader('Cache-Control', 'no-store');
    next();
}

function createRoutes({ auth, adminAuth, authController, userAdminController, loginRateLimit }) {
    const { requerirAutenticacion } = auth;

    // /api/auth
    const autenticacion = express.Router();
    autenticacion.get('/health', authController.health);
    autenticacion.use(sinCache);
    autenticacion.post('/registro', authController.registrar);
    autenticacion.post('/login', loginRateLimit, authController.iniciarSesion);
    autenticacion.post('/google', authController.iniciarSesionGoogle);
    autenticacion.post('/logout', requerirAutenticacion, authController.cerrarSesion);
    autenticacion.get('/me', requerirAutenticacion, authController.usuarioActual);

    // /api/usuarios (permiso usuarios:gestionar, con sesión y rol confirmados en la base)
    const usuarios = express.Router();
    usuarios.use(sinCache, ...adminAuth.conPermiso(PERMISOS.USUARIOS_GESTIONAR));
    usuarios.get('/', userAdminController.listar);
    usuarios.get('/roles', userAdminController.listarRoles);
    usuarios.post('/', userAdminController.crear);
    usuarios.patch('/:id/rol', userAdminController.cambiarRol);
    usuarios.patch('/:id/estado', userAdminController.cambiarEstado);

    return { autenticacion, usuarios };
}

module.exports = { createRoutes };
