// Composition Root de Auth: el ÚNICO lugar donde se crean las dependencias y se conectan.
// Cada clase recibe lo que necesita por constructor (inyección de dependencias), así que
// para probar basta con pasar sustitutos en `overrides` (por ejemplo, un pool en memoria).
const { createPool, createAuthMiddleware, TransactionManager } = require('@tienda/shared');
const { config } = require('./config/env');
const { logger } = require('./config/logger');
const { LIMITES_LOGIN } = require('./domain/loginLimits');

const { UserRepository } = require('./repositories/UserRepository');
const { RevokedSessionRepository } = require('./repositories/RevokedSessionRepository');
const { UserAdminRepository } = require('./repositories/UserAdminRepository');
const { AuditRepository } = require('./repositories/AuditRepository');
const { JwtTokenSigner } = require('./infrastructure/security/JwtTokenSigner');
const { BcryptPasswordHasher } = require('./infrastructure/security/BcryptPasswordHasher');
const { LocalSessionChecker } = require('./infrastructure/security/LocalSessionChecker');
const { DatabaseSessionChecker } = require('./infrastructure/security/DatabaseSessionChecker');
const { GoogleIdTokenVerifier, FunctionGoogleVerifier } = require('./infrastructure/google/GoogleIdTokenVerifier');
const { RedisConnection } = require('./infrastructure/cache/RedisConnection');
const { MemoryLoginAttemptStore } = require('./infrastructure/login-attempts/MemoryLoginAttemptStore');
const { RedisLoginAttemptStore } = require('./infrastructure/login-attempts/RedisLoginAttemptStore');
const { ResilientLoginAttemptStore } = require('./infrastructure/login-attempts/ResilientLoginAttemptStore');
const { SessionIssuer } = require('./services/SessionIssuer');
const { RegistrationService } = require('./services/RegistrationService');
const { LoginService } = require('./services/LoginService');
const { GoogleLoginService } = require('./services/GoogleLoginService');
const { SessionService } = require('./services/SessionService');
const { LoginThrottleService } = require('./services/LoginThrottleService');
const { UserAdminService } = require('./services/UserAdminService');
const { AuthController } = require('./controllers/AuthController');
const { UserAdminController } = require('./controllers/UserAdminController');
const { createLoginRateLimit } = require('./middlewares/loginRateLimit');

// Estrategia del contador de intentos: Redis (con respaldo en memoria) si hay REDIS_URL;
// si no, solo memoria.
function crearAlmacenDeIntentos({ redis, capacidad }) {
    const memoria = new MemoryLoginAttemptStore({ capacidad });
    if (!redis) return memoria;
    return new ResilientLoginAttemptStore({
        principal: new RedisLoginAttemptStore({ redis }),
        respaldo: memoria,
        informarDisponibilidad: redis.logAvailability
    });
}

/**
 * @param {{
 *   pool?, redis?: RedisConnection | null, redisUrl?: string,
 *   googleVerifier?: { verificar(credential): Promise<object> },
 *   verificarGoogle?: (credential: string) => Promise<object>,
 *   loginLimit?: { ventana?: number, porCuenta?: number, porIp?: number, capacidad?: number },
 *   loginAttemptStore?, tokenSigner?, passwordHasher?
 * }} [overrides]
 */
function buildContainer(overrides = {}) {
    // ---- infraestructura ----
    const pool = overrides.pool || createPool({ logger });
    const redisUrl = overrides.redisUrl ?? config.redisUrl;
    let redis = overrides.redis ?? null;
    if (!redis && redisUrl && !overrides.loginAttemptStore) {
        redis = new RedisConnection({ url: redisUrl, logger });
        redis.conectar();
    }
    const tokenSigner = overrides.tokenSigner || new JwtTokenSigner();
    const passwordHasher = overrides.passwordHasher || new BcryptPasswordHasher();
    const googleVerifier = overrides.googleVerifier ||
        (overrides.verificarGoogle ? new FunctionGoogleVerifier(overrides.verificarGoogle) : new GoogleIdTokenVerifier());
    // Auth valida el JWT localmente; la revocación la comprueba SessionService (/me).
    const auth = createAuthMiddleware({ sessionChecker: new LocalSessionChecker() });

    const { ventana, ...resto } = overrides.loginLimit || {};
    const limites = { ...LIMITES_LOGIN, ...resto, ...(ventana ? { ventanaMs: ventana } : {}) };
    const attemptStore = overrides.loginAttemptStore || crearAlmacenDeIntentos({ redis, capacidad: limites.capacidad });

    // ---- repositorios ----
    const userRepository = new UserRepository({ pool });
    const revokedSessionRepository = new RevokedSessionRepository({ pool });
    const userAdminRepository = new UserAdminRepository({ pool });
    const auditRepository = new AuditRepository({ pool });

    // ---- servicios de negocio ----
    const sessionIssuer = new SessionIssuer({ tokenSigner });
    const comun = { userRepository, sessionIssuer, logger };
    const registrationService = new RegistrationService({ passwordHasher, ...comun });
    const loginService = new LoginService({ passwordHasher, ...comun });
    const googleLoginService = new GoogleLoginService({ googleVerifier, ...comun });
    const sessionService = new SessionService({ revokedSessionRepository, userRepository });
    const userAdminService = new UserAdminService({
        userAdminRepository, auditRepository, passwordHasher, logger,
        transactions: new TransactionManager({ pool, logger })
    });
    const loginThrottleService = new LoginThrottleService({ attemptStore, limites });

    // La gestión de usuarios confirma la sesión y el rol en la base antes de cada operación.
    const adminAuth = createAuthMiddleware({ sessionChecker: new DatabaseSessionChecker({ sessionService }) });

    // ---- adaptadores HTTP ----
    return {
        config,
        logger,
        pool,
        redis,
        auth,
        adminAuth,
        loginRateLimit: createLoginRateLimit({ loginThrottleService, trustGatewayIp: config.trustGatewayIp }),
        userAdminController: new UserAdminController({ userAdminService }),
        authController: new AuthController({ registrationService, loginService, googleLoginService, sessionService })
    };
}

module.exports = { buildContainer };
