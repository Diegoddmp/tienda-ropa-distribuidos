// Reglas del límite de intentos de inicio de sesión (mismos valores que la versión en memoria).
//   - por IP:     30 intentos por ventana
//   - por cuenta:  8 intentos por ventana (correo normalizado, máx. 180 caracteres)
//   - ventana:    60 segundos
const LIMITES_LOGIN = Object.freeze({ ventanaMs: 60_000, porCuenta: 8, porIp: 30, capacidad: 10_000 });

const MENSAJE_DEMASIADOS_INTENTOS = 'Demasiados intentos de inicio de sesión. Intente más tarde.';

// Claves que se cuentan en cada intento, en orden: primero la IP, luego la cuenta.
function clavesDeIntento({ ip, correo }, limites = LIMITES_LOGIN) {
    const cuenta = typeof correo === 'string' ? correo.trim().toLowerCase().slice(0, 180) : '';
    return [[`ip:${ip}`, limites.porIp], ...(cuenta ? [[`cuenta:${cuenta}`, limites.porCuenta]] : [])];
}

module.exports = { LIMITES_LOGIN, MENSAJE_DEMASIADOS_INTENTOS, clavesDeIntento };
