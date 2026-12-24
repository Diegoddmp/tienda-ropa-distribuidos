// MongoDB falso en memoria para pruebas unitarias (solo lo que usan los repositorios).
// - insertMany({ ordered: false }) rechaza _id repetidos como el servidor real (código 11000)
//   e inserta el resto.
// - find/countDocuments/aggregate no evalúan filtros: devuelven lo programado en `respuestas`
//   y registran los argumentos recibidos para que las pruebas los verifiquen.

class FakeCollection {
    constructor(nombre) {
        this.nombre = nombre;
        this.docs = new Map();
        this.llamadas = [];
        this.indices = [];
        this.respuestas = { find: [], count: 0, aggregate: [] };
        this.falla = null; // error que lanzarán todas las operaciones (simula MongoDB caído)
    }

    registrar(op, ...args) {
        this.llamadas.push({ op, args });
        if (this.falla) throw this.falla;
    }

    async createIndex(key, opciones) {
        this.registrar('createIndex', key, opciones);
        this.indices.push({ key, ...opciones });
        return opciones.name;
    }

    async findOne(filtro) {
        this.registrar('findOne', filtro);
        const doc = this.docs.get(filtro._id);
        return doc ? structuredClone(doc) : null;
    }

    async updateOne(filtro, { $set }, opciones) {
        this.registrar('updateOne', filtro, $set, opciones);
        const previo = this.docs.get(filtro._id);
        if (!previo && !opciones?.upsert) return { matchedCount: 0 };
        this.docs.set(filtro._id, { ...(previo || { _id: filtro._id }), ...structuredClone($set) });
        return { matchedCount: previo ? 1 : 0, upsertedCount: previo ? 0 : 1 };
    }

    async insertMany(documentos, opciones) {
        this.registrar('insertMany', documentos.length, opciones);
        const writeErrors = [];
        let insertedCount = 0;
        documentos.forEach((doc, index) => {
            if (this.docs.has(doc._id)) {
                writeErrors.push({ index, code: 11000, errmsg: 'E11000 duplicate key error' });
                return;
            }
            this.docs.set(doc._id, structuredClone(doc));
            insertedCount++;
        });
        if (writeErrors.length) {
            const error = new Error('E11000 duplicate key error');
            error.name = 'MongoBulkWriteError';
            error.code = 11000;
            error.writeErrors = writeErrors;
            error.result = { insertedCount };
            throw error;
        }
        return { insertedCount };
    }

    async countDocuments(filtro, opciones) {
        this.registrar('countDocuments', filtro, opciones);
        return this.respuestas.count;
    }

    // Como en el driver real, find() y aggregate() devuelven un cursor; el error llega en toArray().
    find(filtro, opciones) {
        return {
            toArray: async () => {
                this.registrar('find', filtro, opciones);
                return structuredClone(this.respuestas.find);
            }
        };
    }

    aggregate(pipeline, opciones) {
        return {
            toArray: async () => {
                this.registrar('aggregate', pipeline, opciones);
                const respuesta = this.respuestas.aggregate;
                return structuredClone(typeof respuesta === 'function' ? respuesta(pipeline) : respuesta);
            }
        };
    }
}

class FakeDb {
    constructor() {
        this.colecciones = new Map();
    }

    collection(nombre) {
        if (!this.colecciones.has(nombre)) this.colecciones.set(nombre, new FakeCollection(nombre));
        return this.colecciones.get(nombre);
    }

    async command(cmd) {
        return cmd.ping ? { ok: 1 } : {};
    }
}

// Conexión falsa con el mismo contrato que MongoConnection (db()).
class FakeConnection {
    constructor(db = new FakeDb()) {
        this.baseDatos = db;
        this.caida = false;
    }

    async db() {
        if (this.caida) {
            const error = new Error('connect ECONNREFUSED');
            error.name = 'MongoServerSelectionError';
            throw error;
        }
        return this.baseDatos;
    }

    async ping() {
        await (await this.db()).command({ ping: 1 });
    }
}

function errorDeMongo(nombre = 'MongoNetworkError', code) {
    const error = new Error('MongoDB no responde');
    error.name = nombre;
    if (code !== undefined) error.code = code;
    return error;
}

// Logger que guarda los registros en memoria.
function crearLoggerFalso() {
    const registros = [];
    const logger = {};
    for (const nivel of ['error', 'warn', 'info', 'http', 'debug']) {
        logger[nivel] = (message, meta = {}) => registros.push({ level: nivel, message, ...meta });
    }
    logger.registros = registros;
    return logger;
}

module.exports = { FakeCollection, FakeDb, FakeConnection, errorDeMongo, crearLoggerFalso };
