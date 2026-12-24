// Contrato de un almacén de logs (patrón Repository + Strategy).
// LogQueryService depende de esta interfaz, no de dónde viven los registros:
//   - FileLogStore:  lee los archivos JSON de Winston en memoria (modo local, sin MONGO_URL).
//   - MongoLogStore: consulta la colección `logs` de MongoDB (alimentada por LogIngestor).
// Ambas implementaciones deben devolver exactamente los mismos datos para los mismos registros.
//
// filtros: { desdeMs, hastaMs, servicio?, nivel?, tipo?, evento?, requestId?, q?, pagina, limite }
// fuente:  { servicio, disponible, archivos, ultimoRegistro }
class LogStore {
    /** Nombres de los servicios configurados (LOG_SOURCES), para validar el filtro `servicio`. */
    get servicios() {
        throw new Error('LogStore.servicios no implementado');
    }

    /**
     * Página de registros filtrados, más recientes primero.
     * @returns {Promise<{ total: number, registros: object[], fuentes: object[] }>}
     */
    async buscar(_filtros) {
        throw new Error('LogStore.buscar no implementado');
    }

    /**
     * Conteos agrupados para el resumen (ver domain/logSummary.js). Ignora nivel, tipo y evento.
     * @param {{ paso, inicio, cubos }} _plan intervalos de la serie temporal
     * @returns {Promise<{ agregados: object, fuentes: object[] }>}
     */
    async agregar(_filtros, _plan) {
        throw new Error('LogStore.agregar no implementado');
    }
}

module.exports = { LogStore };
