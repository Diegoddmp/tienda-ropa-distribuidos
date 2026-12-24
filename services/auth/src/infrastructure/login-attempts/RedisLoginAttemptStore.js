// Intentos de login en Redis: el contador es compartido por todas las réplicas de Auth.
// Ventana fija por clave con operaciones atómicas en una transacción MULTI:
//   INCR clave                → cuenta el intento
//   PEXPIRE clave ventana NX  → la ventana empieza con el primer intento y no se alarga
//   PTTL clave                → tiempo restante (para Retry-After)
// Claves: auth:login:ip:<ip> y auth:login:cuenta:<correo normalizado>.
const { LoginAttemptStore } = require('./LoginAttemptStore');

const PREFIJO = 'auth:login:';

class RedisLoginAttemptStore extends LoginAttemptStore {
    /** @param {{ redis: import('../cache/RedisConnection').RedisConnection, prefijo?: string }} deps */
    constructor({ redis, prefijo = PREFIJO }) {
        super();
        this.redis = redis;
        this.prefijo = prefijo;
    }

    async registrar(clave, maximo, ventanaMs) {
        const key = this.prefijo + clave;
        const [cantidad, , restanteMs] = await this.redis.ejecutar((client) => client.multi()
            .incr(key)
            .pExpire(key, ventanaMs, 'NX')
            .pTTL(key)
            .exec());

        // El intento que supera el máximo se rechaza (igual que en memoria: hasta `maximo` permitidos).
        if (Number(cantidad) > maximo) {
            const ttl = Number(restanteMs);
            return { permitido: false, reintentarEnMs: ttl > 0 ? ttl : ventanaMs };
        }
        return { permitido: true, reintentarEnMs: 0 };
    }
}

module.exports = { RedisLoginAttemptStore, PREFIJO };
