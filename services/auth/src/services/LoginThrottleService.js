// Límite de intentos de inicio de sesión por IP y por cuenta.
// Las reglas están en domain/loginLimits.js; dónde se cuentan (Redis o memoria) lo decide
// el LoginAttemptStore inyectado (patrón Strategy).
const { AppError } = require('@tienda/shared');
const { LIMITES_LOGIN, MENSAJE_DEMASIADOS_INTENTOS, clavesDeIntento } = require('../domain/loginLimits');

class LoginThrottleService {
    /** @param {{ attemptStore: import('../infrastructure/login-attempts/LoginAttemptStore').LoginAttemptStore, limites? }} deps */
    constructor({ attemptStore, limites = LIMITES_LOGIN }) {
        this.store = attemptStore;
        this.limites = limites;
    }

    // Cuenta el intento. Si se superó algún límite lanza AppError(429) con `retryAfterSeconds`.
    async registrarIntento({ ip, correo }) {
        for (const [clave, maximo] of clavesDeIntento({ ip, correo }, this.limites)) {
            const { permitido, reintentarEnMs } = await this.store.registrar(clave, maximo, this.limites.ventanaMs);
            if (!permitido) {
                const error = new AppError(429, MENSAJE_DEMASIADOS_INTENTOS);
                error.retryAfterSeconds = Math.max(1, Math.ceil(reintentarEnMs / 1000));
                throw error;
            }
        }
    }
}

module.exports = { LoginThrottleService };
