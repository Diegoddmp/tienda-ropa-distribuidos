const { AppError } = require('./http-errors');

function limitarLogin({ ventana = 60_000, porCuenta = 8, porIp = 30, capacidad = 10_000 } = {}) {
    const intentos = new Map();
    let limpiarEn = 0;
    return (req, res, next) => {
        const ahora = Date.now();
        if (ahora >= limpiarEn) {
            for (const [key, intento] of intentos) if (intento.fin <= ahora) intentos.delete(key);
            limpiarEn = ahora + ventana;
        }
        const ip = (process.env.TRUST_GATEWAY_IP === 'true' && req.get('X-Tienda-Client-IP')) || req.ip;
        const correo = typeof req.body?.correo === 'string' ? req.body.correo.trim().toLowerCase().slice(0, 180) : '';
        const claves = [[`ip:${ip}`, porIp], ...(correo ? [[`cuenta:${correo}`, porCuenta]] : [])];
        for (const [clave, maximo] of claves) {
            const anterior = intentos.get(clave);
            const intento = anterior?.fin > ahora ? anterior : { cantidad: 0, fin: ahora + ventana };
            if (intento.cantidad >= maximo || (!intentos.has(clave) && intentos.size >= capacidad)) {
                res.setHeader('Retry-After', Math.max(1, Math.ceil((intento.fin - ahora) / 1000)));
                throw new AppError(429, 'Demasiados intentos de inicio de sesión. Intente más tarde.');
            }
            intentos.set(clave, { fin: intento.fin, cantidad: intento.cantidad + 1 });
        }
        next();
    };
}

module.exports = { limitarLogin };
