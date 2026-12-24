// Conexión a Redis (cliente oficial node-redis) para la caché de Auth.
// - Si Redis no responde, los comandos fallan rápido (sin cola offline) para que el
//   llamador use su alternativa en vez de dejar colgada la petición.
// - El cliente reconecta solo; los errores de socket se registran una vez por cambio de estado.
const { createClient } = require('redis');
const { createAvailabilityLogger } = require('@tienda/shared');

const TIEMPO_MAXIMO_MS = 500;

class RedisConnection {
    /** @param {{ url: string, logger, timeoutMs?: number, client? }} opciones */
    constructor({ url, logger, timeoutMs = TIEMPO_MAXIMO_MS, client }) {
        this.timeoutMs = timeoutMs;
        this.logAvailability = createAvailabilityLogger(logger);
        this.client = client || createClient({
            url,
            disableOfflineQueue: true,
            socket: {
                connectTimeout: 2000,
                // Reintenta con espera creciente (máx. 5 s) mientras Redis no esté disponible.
                reconnectStrategy: (intentos) => Math.min(intentos * 200, 5000)
            }
        });
        // Sin este manejador, un error de socket terminaría el proceso.
        this.client.on('error', () => this.logAvailability('redis', false));
        this.client.on('ready', () => this.logAvailability('redis', true));
        this.conectando = null;
    }

    // Conecta en segundo plano; nunca rechaza (el arranque no depende de Redis).
    conectar() {
        if (!this.conectando) this.conectando = this.client.connect().catch(() => {});
        return this.conectando;
    }

    get disponible() {
        return this.client.isReady;
    }

    // Ejecuta fn(client) con tiempo máximo; falla de inmediato si no hay conexión lista.
    async ejecutar(fn) {
        if (!this.client.isReady) throw new Error('Redis no está conectado');
        let temporizador;
        const limite = new Promise((_resolve, reject) => {
            temporizador = setTimeout(() => reject(new Error('Redis no respondió a tiempo')), this.timeoutMs);
        });
        try {
            return await Promise.race([fn(this.client), limite]);
        } finally {
            clearTimeout(temporizador);
        }
    }

    // Sonda de /health/ready.
    async ping() {
        await this.ejecutar((client) => client.ping());
    }

    async cerrar() {
        if (this.client.isOpen) await this.client.close().catch(() => this.client.destroy());
    }
}

module.exports = { RedisConnection };
