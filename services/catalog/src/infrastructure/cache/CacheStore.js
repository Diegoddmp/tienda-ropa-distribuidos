// Contrato de un almacén de caché (puerto). Los decoradores de repositorio dependen de esta
// interfaz, no de Redis: así se puede cambiar el almacén sin tocar el resto (DIP / OCP).
//
//   get(clave)                 → Promise<string | null>
//   set(clave, valor, ttlSeg)  → Promise<void>
//   del(claves[])              → Promise<void>
//   ping()                     → Promise<void>   (rechaza si el almacén no responde)
//   close()                    → Promise<void>
//   nombre                     → 'redis' | 'memoria' | 'ninguna'

// Null Object: sin REDIS_URL el catálogo funciona igual, siempre contra PostgreSQL.
class NoCacheStore {
    nombre = 'ninguna';
    async get() { return null; }
    async set() {}
    async del() {}
    async ping() {}
    async close() {}
}

// Caché en memoria del proceso, con expiración. Útil en pruebas y desarrollo local;
// no se comparte entre réplicas, por eso en producción se usa Redis.
class MemoryCacheStore {
    nombre = 'memoria';
    #datos = new Map();

    constructor({ ahora = () => Date.now() } = {}) {
        this.ahora = ahora;
    }

    async get(clave) {
        const entrada = this.#datos.get(clave);
        if (!entrada) return null;
        if (entrada.expira <= this.ahora()) {
            this.#datos.delete(clave);
            return null;
        }
        return entrada.valor;
    }

    async set(clave, valor, ttlSegundos) {
        this.#datos.set(clave, { valor, expira: this.ahora() + ttlSegundos * 1000 });
    }

    async del(claves) {
        for (const clave of claves) this.#datos.delete(clave);
    }

    async ping() {}

    async close() {
        this.#datos.clear();
    }
}

module.exports = { NoCacheStore, MemoryCacheStore };
