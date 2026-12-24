// Middleware HTTP del límite de intentos de login: traduce la petición (IP, correo)
// al servicio y, si se rechaza, agrega el encabezado Retry-After a la respuesta 429.
function createLoginRateLimit({ loginThrottleService, trustGatewayIp }) {
    return async (req, res, next) => {
        const ip = (trustGatewayIp && req.get('X-Tienda-Client-IP')) || req.ip;
        try {
            await loginThrottleService.registrarIntento({ ip, correo: req.body?.correo });
        } catch (error) {
            if (error.retryAfterSeconds) res.setHeader('Retry-After', error.retryAfterSeconds);
            throw error;
        }
        next();
    };
}

module.exports = { createLoginRateLimit };
