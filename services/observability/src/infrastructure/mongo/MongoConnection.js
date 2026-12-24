// Conexión perezosa y reintentable a MongoDB (una por proceso).
// - El servicio arranca aunque MongoDB no esté disponible: db() intenta conectar en cada
//   llamada hasta lograrlo (el ingestor la llama en cada ciclo, así que reintenta solo).
// - Una vez conectado, el driver reconecta por su cuenta; mientras tanto las operaciones fallan
//   y los repositorios responden 503.
// - Al conectar por primera vez se ejecuta `alConectar(db)` (creación de índices).
const { MongoClient } = require('mongodb');

class MongoConnection {
    /**
     * @param {{
     *   url: string, dbName: string,
     *   alConectar?: (db: import('mongodb').Db) => Promise<void>,
     *   crearCliente?: (url: string) => MongoClient
     * }} opciones
     */
    constructor({ url, dbName, alConectar = async () => {}, crearCliente }) {
        this.url = url;
        this.dbName = dbName;
        this.alConectar = alConectar;
        this.crearCliente = crearCliente || ((u) => new MongoClient(u, {
            appName: 'tienda-observability',
            serverSelectionTimeoutMS: 3000,
            connectTimeoutMS: 3000
        }));
        this.cliente = null;
        this.baseDatos = null;
        this.conectando = null;
    }

    async db() {
        if (this.baseDatos) return this.baseDatos;
        // Llamadas concurrentes comparten el mismo intento de conexión.
        this.conectando ||= this.conectar().finally(() => { this.conectando = null; });
        return this.conectando;
    }

    async conectar() {
        const cliente = this.crearCliente(this.url);
        try {
            await cliente.connect();
            const db = cliente.db(this.dbName);
            await this.alConectar(db);
            this.cliente = cliente;
            this.baseDatos = db;
            return db;
        } catch (error) {
            await cliente.close().catch(() => {});
            throw error;
        }
    }

    // Sonda de /health/ready.
    async ping() {
        await (await this.db()).command({ ping: 1 });
    }

    async cerrar() {
        const cliente = this.cliente;
        this.cliente = null;
        this.baseDatos = null;
        await cliente?.close();
    }
}

module.exports = { MongoConnection };
