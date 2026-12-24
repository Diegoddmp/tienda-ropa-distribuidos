// Repositorio de escritura que usa LogIngestor (colecciones `logs` e `ingest_offsets`).
// Aísla al ingestor de MongoDB: en pruebas se sustituye por uno en memoria o por colecciones falsas.
//
// ingest_offsets: { _id: '<servicio>/<archivo base>', service, file, dia: Date, offset, gz, size, mtimeMs, actualizado }
//   offset: bytes (del contenido descomprimido en .gz) ya ingeridos. Tras reiniciar se continúa desde ahí.
const { COLECCIONES } = require('./mongo/collections');

const DUPLICADO = 11000;

function soloDuplicados(error) {
    if (error?.code === DUPLICADO) return true;
    const errores = [].concat(error?.writeErrors || []);
    return errores.length > 0 && errores.every((e) => e.code === DUPLICADO);
}

class IngestRepository {
    /** @param {{ connection: { db: () => Promise<import('mongodb').Db> } }} opciones */
    constructor({ connection }) {
        this.connection = connection;
    }

    async coleccion(nombre) {
        return (await this.connection.db()).collection(nombre);
    }

    // Comprueba que la base responde (conecta si hace falta). Lanza si no está disponible.
    async preparar() {
        await this.connection.db();
    }

    async obtenerOffset(id) {
        return (await this.coleccion(COLECCIONES.OFFSETS)).findOne({ _id: id });
    }

    async guardarOffset({ _id, ...campos }) {
        await (await this.coleccion(COLECCIONES.OFFSETS)).updateOne(
            { _id },
            { $set: { ...campos, actualizado: new Date() } },
            { upsert: true }
        );
    }

    /**
     * Inserta sin orden (ordered:false): si algunos documentos ya existen (mismo _id),
     * se insertan los demás y los duplicados se ignoran.
     * @returns {Promise<{ insertados: number, duplicados: number }>}
     */
    async insertarRegistros(documentos) {
        if (!documentos.length) return { insertados: 0, duplicados: 0 };
        const logs = await this.coleccion(COLECCIONES.LOGS);
        try {
            const r = await logs.insertMany(documentos, { ordered: false });
            return { insertados: r.insertedCount, duplicados: 0 };
        } catch (error) {
            if (!soloDuplicados(error)) throw error;
            const duplicados = [].concat(error.writeErrors || []).length || 1;
            const insertados = error.result?.insertedCount ?? error.insertedCount ?? documentos.length - duplicados;
            return { insertados, duplicados };
        }
    }
}

module.exports = { IngestRepository, soloDuplicados };
