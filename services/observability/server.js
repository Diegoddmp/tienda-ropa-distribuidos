// Punto de entrada de Observability: valida configuración, inicia el ingestor (si hay MongoDB)
// y escucha. La construcción de la aplicación está en src/app.js.
// Servicio interno: lee los logs JSON de Gateway, Auth, Catalog y Sales (volúmenes en solo
// lectura) y los expone a administradores en /api/logs. Solo la consola de administración
// (admin-console) llega a este servicio; el API Gateway de la tienda no lo publica.
const { startService, secretoJwt } = require('@tienda/shared');

if (require.main === module) {
    const { config } = require('./src/config/env');
    const { logger } = require('./src/config/logger');
    const { createObservabilityServer } = require('./src/app');

    startService({
        logger,
        port: config.port,
        host: config.host,
        validateConfig: () => { secretoJwt(); },
        createServer: () => {
            const creado = createObservabilityServer();
            // El ingestor reintenta la conexión a MongoDB en cada ciclo: el servicio arranca
            // aunque la base aún no esté disponible.
            creado.container.ingestor?.iniciar();
            return creado;
        }
    });
}

module.exports = {
    createObservabilityServer: (...args) => require('./src/app').createObservabilityServer(...args)
};
