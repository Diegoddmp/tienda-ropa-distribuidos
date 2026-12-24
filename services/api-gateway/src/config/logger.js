// Logger único del API Gateway.
const { createLogger } = require('@tienda/shared');
const { config } = require('./env');

const logger = createLogger(config.serviceName, { logDir: config.logDir });

module.exports = { logger };
