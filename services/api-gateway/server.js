// Punto de entrada del API Gateway. La construcción está en src/app.js.
const { createGateway } = require('./src/app');

if (require.main === module) {
    const { startService } = require('@tienda/shared');
    const { config } = require('./src/config/env');
    const { logger } = require('./src/config/logger');

    startService({
        logger,
        port: config.port,
        host: config.host,
        createServer: () => createGateway(config.upstreams)
    });
}

module.exports = { createGateway };
