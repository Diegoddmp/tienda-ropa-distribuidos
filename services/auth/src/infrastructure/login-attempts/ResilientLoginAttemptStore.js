// Decorador con respaldo: usa el almacén principal (Redis) y, si falla en una llamada,
// cuenta ese intento en el almacén de respaldo (memoria) para no romper el login.
// El cambio de disponibilidad se registra UNA vez (dependency_unavailable / dependency_ready).
const { LoginAttemptStore } = require('./LoginAttemptStore');

class ResilientLoginAttemptStore extends LoginAttemptStore {
    /**
     * @param {{ principal: LoginAttemptStore, respaldo: LoginAttemptStore,
     *           informarDisponibilidad: (dependencia: string, lista: boolean) => void, dependencia?: string }} deps
     */
    constructor({ principal, respaldo, informarDisponibilidad, dependencia = 'redis' }) {
        super();
        this.principal = principal;
        this.respaldo = respaldo;
        this.informar = informarDisponibilidad;
        this.dependencia = dependencia;
    }

    async registrar(clave, maximo, ventanaMs) {
        try {
            const resultado = await this.principal.registrar(clave, maximo, ventanaMs);
            this.informar(this.dependencia, true);
            return resultado;
        } catch {
            this.informar(this.dependencia, false);
            return this.respaldo.registrar(clave, maximo, ventanaMs);
        }
    }
}

module.exports = { ResilientLoginAttemptStore };
