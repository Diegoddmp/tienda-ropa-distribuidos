// Casos de uso del panel de observabilidad: listado paginado y resumen de logs.
// Depende de la abstracción LogStore (inversión de dependencias): no sabe si los registros
// vienen de archivos o de MongoDB.
const { AppError } = require('@tienda/shared');
const { planIntervalos, construirResumen, metaPagina } = require('../domain/logSummary');

class LogQueryService {
    /** @param {{ logStore: import('../repositories/LogStore').LogStore, tiempoMaximoMs?: number }} opciones */
    constructor({ logStore, tiempoMaximoMs = 8000 }) {
        this.store = logStore;
        this.tiempoMaximoMs = tiempoMaximoMs;
    }

    get servicios() {
        return this.store.servicios;
    }

    // Evita que una consulta grande bloquee el servicio.
    conLimiteDeTiempo(promesa) {
        let temporizador;
        const limite = new Promise((_, rechazar) => {
            temporizador = setTimeout(() => rechazar(new AppError(504, 'La consulta de logs tardó demasiado', {
                action: 'Reduzca el rango de fechas o agregue filtros.'
            })), this.tiempoMaximoMs);
        });
        return Promise.race([promesa, limite]).finally(() => clearTimeout(temporizador));
    }

    // GET /api/logs → { total, pagina, limite, paginas, registros, fuentes, servicios }
    async listar(filtros) {
        const { total, registros, fuentes } = await this.conLimiteDeTiempo(this.store.buscar(filtros));
        return { ...metaPagina(total, filtros), registros, fuentes, servicios: this.servicios };
    }

    // GET /api/logs/resumen → ver domain/logSummary.construirResumen
    async resumir(filtros) {
        const plan = planIntervalos(filtros.desdeMs, filtros.hastaMs);
        const { agregados, fuentes } = await this.conLimiteDeTiempo(this.store.agregar(filtros, plan));
        return construirResumen(agregados, filtros, plan, fuentes);
    }
}

module.exports = { LogQueryService };
