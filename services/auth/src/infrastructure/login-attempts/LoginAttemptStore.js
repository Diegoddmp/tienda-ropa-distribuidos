// Contrato del almacén de intentos de inicio de sesión (patrón Strategy).
// LoginThrottleService solo conoce esta interfaz; la implementación se elige en container.js:
//   - RedisLoginAttemptStore   cuando hay REDIS_URL (compartido entre réplicas de Auth)
//   - MemoryLoginAttemptStore  en desarrollo local y pruebas
//
// registrar(clave, maximo, ventanaMs) cuenta un intento para `clave` y devuelve
//   { permitido: boolean, reintentarEnMs: number }
// permitido = false cuando la clave ya alcanzó `maximo` intentos en la ventana actual.
class LoginAttemptStore {
    // eslint-disable-next-line no-unused-vars
    async registrar(clave, maximo, ventanaMs) {
        throw new Error('LoginAttemptStore.registrar() no está implementado');
    }
}

module.exports = { LoginAttemptStore };
