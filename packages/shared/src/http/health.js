// Rutas de salud comunes:
//   GET /health        → el proceso responde
//   GET /health/ready  → todas las dependencias (por ejemplo PostgreSQL) responden
const { AppError } = require('../errors/AppError');
const { createAvailabilityLogger } = require('../logging/createLogger');

/**
 * @param {import('express').Express | import('express').Router} app
 * @param {{ logger, checks?: Record<string, { probe: () => Promise<void>, message: string }> }} opciones
 */
function registerHealthRoutes(app, { logger, checks = {} }) {
    const logAvailability = createAvailabilityLogger(logger);

    app.get('/health', (_req, res) => {
        res.json({ status: 'ok' });
    });

    app.get('/health/ready', async (_req, res) => {
        for (const [dependencia, { probe, message }] of Object.entries(checks)) {
            try {
                await probe();
                logAvailability(dependencia, true);
            } catch {
                logAvailability(dependencia, false);
                throw new AppError(503, message);
            }
        }
        res.json({ status: 'ready' });
    });
}

module.exports = { registerHealthRoutes };
