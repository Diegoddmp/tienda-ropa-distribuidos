// Mapa de rutas de Observability: URL → middleware de seguridad → controlador.
// Exige el permiso logs:ver (hoy solo el administrador; Auth confirma que la sesión sigue vigente).
const express = require('express');
const { PERMISOS } = require('@tienda/shared');

function createRoutes({ auth, logController }) {
    const verLogs = auth.conPermiso(PERMISOS.LOGS_VER);
    const logs = express.Router();
    logs.get('/', ...verLogs, logController.listar);
    logs.get('/resumen', ...verLogs, logController.resumen);
    return { logs };
}

module.exports = { createRoutes };
