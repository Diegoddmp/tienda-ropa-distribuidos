// Almacén de logs en MongoDB (estrategia cuando MONGO_URL está configurada).
// Las consultas se resuelven en la base: find() con filtros/orden/página para el listado y un
// pipeline de agregación para el resumen. LogIngestor mantiene la colección al día.
const { LogStore } = require('./LogStore');
const { COLECCIONES } = require('./mongo/collections');
const { aRegistroPublico } = require('./mongo/logMapper');
const { conMongo } = require('./mongo/mongoErrors');
const q = require('./mongo/mongoQueries');

class MongoLogStore extends LogStore {
    /**
     * @param {{
     *   connection: { db: () => Promise<import('mongodb').Db> },
     *   fuentes: Array<{ servicio: string }>,
     *   estadoFuentes?: { disponible: (servicio: string) => boolean | undefined },
     *   maxTimeMS?: number, ahora?: () => number
     * }} opciones
     */
    constructor({ connection, fuentes, estadoFuentes, maxTimeMS = 7000, ahora = () => Date.now() }) {
        super();
        this.connection = connection;
        this.fuentesConfiguradas = fuentes;
        this.estadoFuentes = estadoFuentes;
        this.maxTimeMS = maxTimeMS;
        this.ahora = ahora;
    }

    get servicios() {
        return this.fuentesConfiguradas.map((f) => f.servicio);
    }

    async coleccion(nombre) {
        return (await this.connection.db()).collection(nombre);
    }

    buscar(filtros) {
        return conMongo(async () => {
            const logs = await this.coleccion(COLECCIONES.LOGS);
            const filtro = q.construirFiltro(filtros);
            const [total, documentos, fuentes] = await Promise.all([
                logs.countDocuments(filtro, { maxTimeMS: this.maxTimeMS }),
                logs.find(filtro, q.opcionesPagina(filtros, this.maxTimeMS)).toArray(),
                this.fuentes(filtros)
            ]);
            return { total, registros: documentos.map(aRegistroPublico), fuentes };
        });
    }

    agregar(filtros, plan) {
        return conMongo(async () => {
            const logs = await this.coleccion(COLECCIONES.LOGS);
            const [resultado, fuentes] = await Promise.all([
                logs.aggregate(q.pipelineResumen(filtros, plan), { maxTimeMS: this.maxTimeMS, allowDiskUse: true }).toArray(),
                this.fuentes(filtros)
            ]);
            return { agregados: q.leerAgregados(resultado[0]), fuentes };
        });
    }

    // Estado de cada fuente: { servicio, disponible, archivos, ultimoRegistro } (mismo formato que en archivos).
    async fuentes({ desdeMs, hastaMs, servicio }) {
        const servicios = this.servicios.filter((s) => !servicio || s === servicio);
        const rango = q.rangoDeArchivos({ desdeMs, hastaMs }, this.ahora());
        const [logs, offsets] = await Promise.all([this.coleccion(COLECCIONES.LOGS), this.coleccion(COLECCIONES.OFFSETS)]);
        const [ultimos, archivos] = await Promise.all([
            logs.aggregate(q.pipelineUltimoRegistro(servicios, rango), { maxTimeMS: this.maxTimeMS }).toArray(),
            offsets.aggregate(q.pipelineArchivos(servicios, rango), { maxTimeMS: this.maxTimeMS }).toArray()
        ]);
        const ultimoPor = new Map(ultimos.map((u) => [u._id, u.ultimo]));
        const archivosPor = new Map(archivos.map((a) => [a._id, Number(a.archivos)]));
        return servicios
            .map((s) => {
                const total = archivosPor.get(s) || 0;
                const ultimo = ultimoPor.get(s);
                // Si el ingestor aún no revisó la fuente, se considera disponible si ya tiene archivos ingeridos.
                const disponible = this.estadoFuentes?.disponible(s) ?? total > 0;
                return {
                    servicio: s,
                    disponible,
                    archivos: total,
                    ultimoRegistro: ultimo ? new Date(ultimo).toISOString() : null
                };
            })
            .sort((a, b) => a.servicio.localeCompare(b.servicio));
    }
}

module.exports = { MongoLogStore };
