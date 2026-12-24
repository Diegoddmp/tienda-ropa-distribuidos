// Confirma con Auth que la sesión del token sigue vigente (no revocada, mismo rol).
// Es un adaptador HTTP: los middlewares dependen de "un verificador de sesión",
// no de cómo se consulta. Sin SESSION_AUTH_URL no se comprueba nada (modo local).
const { AppError } = require('../errors/AppError');

class SessionChecker {
    /** @param {{ authUrl?: string, timeoutMs?: number }} [opciones] */
    constructor({ authUrl = process.env.SESSION_AUTH_URL, timeoutMs = 1200 } = {}) {
        this.authUrl = authUrl;
        this.timeoutMs = timeoutMs;
    }

    get habilitado() {
        return Boolean(this.authUrl);
    }

    async comprobar(token, usuario, requestId) {
        if (!this.authUrl) return;

        let respuesta;
        try {
            respuesta = await fetch(new URL('/api/auth/me', this.authUrl), {
                redirect: 'error',
                headers: { Authorization: 'Bearer ' + token, ...(requestId ? { 'X-Request-ID': requestId } : {}) },
                signal: AbortSignal.timeout(this.timeoutMs)
            });
            if (respuesta.ok) {
                const { usuario: vigente } = await respuesta.json();
                if (vigente?.id !== usuario.id || vigente?.rol !== usuario.rol) {
                    throw new AppError(401, 'El usuario o sus permisos cambiaron');
                }
            } else {
                await respuesta.body?.cancel();
            }
        } catch (error) {
            if (error instanceof AppError) throw error;
            throw new AppError(503, 'No se pudo verificar la sesión');
        }
        if (respuesta.status === 401 || respuesta.status === 403) throw new AppError(401, 'La sesión ya no está disponible');
        if (!respuesta.ok) throw new AppError(503, 'No se pudo verificar la sesión');
    }
}

module.exports = { SessionChecker };
