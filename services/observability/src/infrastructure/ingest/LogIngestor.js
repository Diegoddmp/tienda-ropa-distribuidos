// Ingestor de logs: cada LOG_INGEST_INTERVAL_MS lee lo NUEVO de los archivos de Winston de cada
// fuente (LOG_SOURCES) y lo inserta en MongoDB. Es un proceso en segundo plano (no atiende HTTP).
//
// Garantías:
// - Sin duplicados tras reiniciar: el byte leído de cada archivo se guarda en `ingest_offsets`.
// - Sin duplicados aunque se relea algo (fallo a mitad de ciclo, rotación .log → .log.gz):
//   cada documento tiene un _id determinista (fuente + archivo + byte + contenido) y las
//   inserciones con ordered:false ignoran los _id repetidos.
// - Un archivo rotado y comprimido (.gz) se identifica por su nombre base, así que continúa
//   desde el offset del archivo activo que reemplaza.
// - Si MongoDB no responde, el ciclo se omite y se registra `dependency_unavailable` una sola vez
//   (y `dependency_ready` cuando vuelve).
const { stat } = require('node:fs/promises');
const { createAvailabilityLogger } = require('@tienda/shared');
const { parsearLinea } = require('../../domain/logRecord');
const { aDocumento, idDeRegistro } = require('../../repositories/mongo/logMapper');
const { esErrorDeMongo } = require('../../repositories/mongo/mongoErrors');
const { leerLineasDesde } = require('../files/lineScanner');

const DEPENDENCIA = 'mongodb';

class LogIngestor {
    /**
     * @param {{
     *   fuentes: Array<{ servicio: string, dir: string }>,
     *   directorio: import('../files/logSources').LogDirectory,
     *   repositorio: import('../../repositories/IngestRepository').IngestRepository,
     *   logger, intervaloMs?: number, tamanoLote?: number
     * }} opciones
     */
    constructor({ fuentes, directorio, repositorio, logger, intervaloMs = 5000, tamanoLote = 1000 }) {
        this.fuentes = fuentes;
        this.directorio = directorio;
        this.repositorio = repositorio;
        this.logger = logger;
        this.intervaloMs = intervaloMs;
        this.tamanoLote = tamanoLote;
        this.reportarDisponibilidad = createAvailabilityLogger(logger);
        this.estado = new Map(); // servicio → directorio disponible (última revisión)
        this.offsets = new Map(); // caché de ingest_offsets: evita consultar MongoDB por archivos sin cambios
        this.cicloEnCurso = null;
        this.temporizador = null;
        this.detenido = true;
    }

    // Usado por MongoLogStore para informar `fuentes[].disponible`.
    disponible(servicio) {
        return this.estado.get(servicio);
    }

    iniciar() {
        if (!this.detenido) return;
        this.detenido = false;
        const tick = async () => {
            await this.ejecutarCiclo();
            if (!this.detenido) this.temporizador = setTimeout(tick, this.intervaloMs);
        };
        this.temporizador = setTimeout(tick, 0);
    }

    async detener() {
        this.detenido = true;
        clearTimeout(this.temporizador);
        await this.cicloEnCurso;
    }

    // Un ciclo completo. Nunca lanza: los fallos se registran y se reintenta en el siguiente.
    ejecutarCiclo() {
        // Los ciclos no se solapan: si uno tarda más que el intervalo, se reutiliza.
        this.cicloEnCurso ||= this.ciclo().finally(() => { this.cicloEnCurso = null; });
        return this.cicloEnCurso;
    }

    async ciclo() {
        try {
            await this.repositorio.preparar();
        } catch {
            this.reportarDisponibilidad(DEPENDENCIA, false);
            return { omitido: true, insertados: 0 };
        }
        this.reportarDisponibilidad(DEPENDENCIA, true);

        let insertados = 0;
        try {
            for (const fuente of this.fuentes) {
                const { disponible, archivos } = await this.directorio.archivosDe(fuente);
                this.estado.set(fuente.servicio, disponible);
                for (const archivo of archivos) insertados += await this.ingerirArchivo(fuente.servicio, archivo);
            }
        } catch (error) {
            if (esErrorDeMongo(error)) {
                this.reportarDisponibilidad(DEPENDENCIA, false);
                return { omitido: true, insertados };
            }
            this.logger.error('Falló la ingesta de logs', { type: 'application', event: 'log_ingest_failed', code: error.code });
            return { omitido: true, insertados };
        }
        if (insertados) {
            this.logger.debug('Logs ingeridos en MongoDB', { type: 'application', event: 'logs_ingested', total: insertados });
        }
        return { omitido: false, insertados };
    }

    async offsetDe(id) {
        if (!this.offsets.has(id)) this.offsets.set(id, await this.repositorio.obtenerOffset(id));
        return this.offsets.get(id);
    }

    // Desde qué byte leer el archivo, o null si no hay nada nuevo.
    static inicioDeLectura(archivo, info, previo) {
        if (archivo.gz) {
            // Un .gz no cambia: si ya se ingirió completo con el mismo tamaño, se omite.
            if (previo?.gz && previo.size === info.size && previo.mtimeMs === info.mtimeMs) return null;
            return previo && !previo.gz ? previo.offset : 0;
        }
        if (previo?.gz) return null; // el activo ya fue rotado y comprimido: se lee el .gz
        if (previo && info.size >= previo.offset) return info.size === previo.offset ? null : previo.offset;
        return 0; // archivo nuevo o truncado
    }

    async ingerirArchivo(servicio, archivo) {
        let info;
        try {
            info = await stat(archivo.ruta);
        } catch {
            return 0; // rotado o eliminado durante el ciclo
        }
        const id = `${servicio}/${archivo.base}`;
        const previo = await this.offsetDe(id);
        const desde = LogIngestor.inicioDeLectura(archivo, info, previo);
        if (desde === null) return 0;

        const documentos = [];
        const { fin, completo } = await leerLineasDesde(archivo, desde, (linea, offset) => {
            const registro = parsearLinea(linea.trim(), servicio);
            if (registro) documentos.push(aDocumento(registro, idDeRegistro(servicio, archivo.base, offset, linea)));
        }, archivo.gz ? undefined : info.size);

        let insertados = 0;
        for (let i = 0; i < documentos.length; i += this.tamanoLote) {
            insertados += (await this.repositorio.insertarRegistros(documentos.slice(i, i + this.tamanoLote))).insertados;
        }
        // Un .gz a medio escribir no se marca como leído: se reintenta (los duplicados se ignoran).
        if (archivo.gz && !completo) return insertados;

        const offset = {
            _id: id, service: servicio, file: archivo.base, dia: new Date(archivo.dia),
            offset: fin, gz: archivo.gz, size: info.size, mtimeMs: info.mtimeMs
        };
        await this.repositorio.guardarOffset(offset);
        this.offsets.set(id, offset);
        return insertados;
    }
}

module.exports = { LogIngestor };
