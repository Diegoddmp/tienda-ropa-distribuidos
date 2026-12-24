// Adaptador de CacheStore sobre Redis (paquete oficial `redis`).
// - Sin cola offline: si Redis no está conectado, el comando falla en el acto y la capa
//   de caché responde desde PostgreSQL (nunca se queda esperando a Redis).
// - Cada comando tiene un tiempo límite corto.
// - El cliente se reconecta solo; los errores se registran en CacheAside (una sola vez).
const { createClient } = require('redis');

class RedisCacheStore {
    nombre = 'redis';

    /** @param {{ url?: string, timeoutMs?: number, client?: import('redis').RedisClientType }} opciones */
    constructor({ url, timeoutMs = 500, client } = {}) {
        this.timeoutMs = timeoutMs;
        this.client = client || createClient({
            url,
            disableOfflineQueue: true,
            socket: {
                connectTimeout: 2000,
                reconnectStrategy: (intentos) => Math.min(200 * intentos, 5000)
            }
        });
        // Sin este manejador, un error de conexión terminaría el proceso.
        this.client.on('error', () => {});
    }

    // Conecta en segundo plano: el servicio arranca aunque Redis aún no esté listo.
    conectar() {
        if (!this.client.isOpen) this.client.connect().catch(() => {});
        return this;
    }

    get(clave) {
        return this.#conLimite(() => this.client.get(clave));
    }

    async set(clave, valor, ttlSegundos) {
        await this.#conLimite(() => this.client.set(clave, valor, { expiration: { type: 'EX', value: ttlSegundos } }));
    }

    async del(claves) {
        if (claves.length) await this.#conLimite(() => this.client.del(claves));
    }

    async ping() {
        await this.#conLimite(() => this.client.ping());
    }

    async close() {
        if (this.client.isOpen) await this.client.close();
    }

    async #conLimite(comando) {
        if (!this.client.isReady) throw new Error('Redis no está conectado');
        let temporizador;
        const limite = new Promise((_resolve, reject) => {
            temporizador = setTimeout(() => reject(new Error('Redis tardó demasiado en responder')), this.timeoutMs);
        });
        try {
            return await Promise.race([comando(), limite]);
        } finally {
            clearTimeout(temporizador);
        }
    }
}

module.exports = { RedisCacheStore };
