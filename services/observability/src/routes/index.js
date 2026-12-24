// Mapa de rutas de Observability: URL → middleware de seguridad → controlador.
// Solo administradores (JWT con rol administrador; Auth confirma que la sesión sigue vigente).
const express = require('express');

function createRoutes({ auth, logController }) {
    const logs = express.Router();
    logs.get('/', ...auth.soloAdministrador, logController.listar);
    logs.get('/resumen', ...auth.soloAdministrador, logController.resumen);
    return { logs };
}

module.exports = { createRoutes };
