// Patrón cache-aside sobre cualquier CacheStore, tolerante a fallos:
//   obtener(clave, cargar): lee de la caché; si no está, llama a cargar() (PostgreSQL)
//   y guarda el resultado como JSON con TTL.
//   invalidar(claves): borra las claves tras una escritura.
// Si el almacén falla, se omite la caché (la petición nunca falla por ella) y se registra
// UNA vez `dependency_unavailable`; cuando vuelve a responder, `dependency_ready`.

class CacheAside {
    #disponible = true;

    /** @param {{ store, ttlSeconds: number, logger }} deps */
    constructor({ store, ttlSeconds, logger }) {
        this.store = store;
        this.ttlSeconds = ttlSeconds;
        this.logger = logger;
    }

    async obtener(clave, cargar) {
        const guardado = await this.#intentar(() => this.store.get(clave));
        if (typeof guardado === 'string') {
            try {
                return JSON.parse(guardado);
            } catch {
                // Entrada corrupta: se ignora y se recarga desde la base.
            }
        }
        const valor = await cargar();
        // No se guardan ausencias (null): un 404 no debe quedar fijado en la caché.
        if (valor != null) await this.#intentar(() => this.store.set(clave, JSON.stringify(valor), this.ttlSeconds));
        return valor;
    }

    async invalidar(claves) {
        await this.#intentar(() => this.store.del(claves));
    }

    async #intentar(operacion) {
        try {
            const resultado = await operacion();
            this.#marcar(true);
            return resultado;
        } catch {
            this.#marcar(false);
            return undefined;
        }
    }

    #marcar(disponible) {
        if (this.#disponible === disponible) return;
        this.#disponible = disponible;
        this.logger[disponible ? 'info' : 'error'](
            disponible ? 'Dependencia disponible' : 'Dependencia no disponible',
            {
                type: 'application',
                event: disponible ? 'dependency_ready' : 'dependency_unavailable',
                dependency: 'redis',
                status: disponible ? 200 : 503
            }
        );
    }
}

module.exports = { CacheAside };
