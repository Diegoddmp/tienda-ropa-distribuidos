// Almacén de logs basado en archivos (estrategia por defecto cuando no hay MONGO_URL).
// Lee los archivos de Winston con LogFileReader y filtra / agrega en memoria.
const { LogStore } = require('./LogStore');
const { LogFileReader } = require('../infrastructure/files/LogFileReader');
const { coincide, publico } = require('../domain/logRecord');
const { agregarRegistros } = require('../domain/logSummary');

class FileLogStore extends LogStore {
    /** @param {{ raiz?: string, fuentes?: Array<{ servicio, dir }>, reader?: LogFileReader }} opciones */
    constructor({ raiz, fuentes, reader } = {}) {
        super();
        this.reader = reader || new LogFileReader({ raiz, fuentes });
    }

    get servicios() {
        return this.reader.fuentes.map((f) => f.servicio);
    }

    // Lectura cruda del rango (registros sin filtrar ni ordenar + estado de las fuentes).
    leer(rango) {
        return this.reader.leer(rango);
    }

    async buscar(filtros) {
        const { registros, fuentes } = await this.reader.leer(filtros);
        const filtrados = registros.filter((r) => coincide(r, filtros));
        // Más recientes primero; a igual instante, orden estable por servicio.
        filtrados.sort((a, b) => b.ms - a.ms || String(a.service).localeCompare(String(b.service)));
        const inicio = (filtros.pagina - 1) * filtros.limite;
        return {
            total: filtrados.length,
            registros: filtrados.slice(inicio, inicio + filtros.limite).map(publico),
            fuentes
        };
    }

    async agregar(filtros, plan) {
        const { registros, fuentes } = await this.reader.leer(filtros);
        const enRango = registros.filter((r) => coincide(r, { ...filtros, nivel: undefined, tipo: undefined, evento: undefined }));
        return { agregados: agregarRegistros(enRango, plan), fuentes };
    }
}

module.exports = { FileLogStore };
