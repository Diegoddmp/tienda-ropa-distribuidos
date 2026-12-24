// Lector en memoria de los archivos JSON reales de Winston (antes lib/lector.js).
// - Tolera líneas incompletas o dañadas, archivos ausentes y rotación concurrente.
// - Los archivos .gz rotados no cambian: se guardan en caché. El archivo activo se lee
//   de forma incremental desde el último byte procesado.
// - Solo devuelve campos permitidos de cada registro, nunca el archivo completo.
const { stat } = require('node:fs/promises');
const { parsearLinea } = require('../../domain/logRecord');
const { LogDirectory } = require('./logSources');
const { leerLineasDesde } = require('./lineScanner');

const MAX_REGISTROS_EN_CACHE = 400_000;

class LogFileReader {
    /** @param {{ raiz: string, fuentes: Array<{ servicio, dir }>, ahora?: () => number }} opciones */
    constructor({ raiz, fuentes, ahora = () => Date.now() }) {
        this.directorio = new LogDirectory({ raiz, ahora });
        this.fuentes = fuentes;
        this.cache = new Map(); // ruta → { mtimeMs, size, offset, registros, gz }
        this.enCurso = new Map(); // ruta → promesa: consultas concurrentes no leen dos veces lo mismo
    }

    // Serializa las lecturas de un mismo archivo entre consultas concurrentes.
    leerArchivo(archivo, servicio) {
        const previa = this.enCurso.get(archivo.ruta) || Promise.resolve();
        const actual = previa.catch(() => {}).then(() => this.leerArchivoSinBloqueo(archivo, servicio));
        const limpieza = actual.finally(() => {
            if (this.enCurso.get(archivo.ruta) === limpieza) this.enCurso.delete(archivo.ruta);
        });
        limpieza.catch(() => {});
        this.enCurso.set(archivo.ruta, limpieza);
        return actual;
    }

    async leerArchivoSinBloqueo(archivo, servicio) {
        const { ruta, gz } = archivo;
        let info;
        try {
            info = await stat(ruta);
        } catch {
            this.cache.delete(ruta); // rotado o eliminado mientras se consultaba
            return [];
        }
        const previo = this.cache.get(ruta);
        const nuevos = [];
        const alLeer = (linea) => {
            const registro = parsearLinea(linea.trim(), servicio);
            if (registro) nuevos.push(registro);
        };

        if (gz) {
            if (previo && previo.mtimeMs === info.mtimeMs && previo.size === info.size) return previo.registros;
            const { completo } = await leerLineasDesde(archivo, 0, alLeer);
            // gzip incompleto (rotación en curso): se usa lo leído y se reintenta la próxima vez
            if (completo) this.guardar(ruta, { mtimeMs: info.mtimeMs, size: info.size, registros: nuevos });
            return nuevos;
        }

        // Archivo activo: lectura incremental desde el último byte de línea completa.
        let registros = [];
        let offset = 0;
        if (previo && !previo.gz && info.size >= previo.offset) {
            if (info.size === previo.offset) return previo.registros;
            registros = previo.registros;
            offset = previo.offset;
        }
        const { fin } = await leerLineasDesde(archivo, offset, alLeer, info.size);
        registros = registros.concat(nuevos);
        this.guardar(ruta, { mtimeMs: info.mtimeMs, size: info.size, offset: fin, registros, gz: false });
        return registros;
    }

    guardar(ruta, valor) {
        this.cache.delete(ruta);
        this.cache.set(ruta, valor);
        // Límite de memoria: se descartan las entradas más antiguas de la caché.
        let total = 0;
        for (const v of this.cache.values()) total += v.registros.length;
        for (const [clave, v] of this.cache) {
            if (total <= MAX_REGISTROS_EN_CACHE || clave === ruta) break;
            total -= v.registros.length;
            this.cache.delete(clave);
        }
    }

    // Devuelve { registros (sin ordenar), fuentes: [{ servicio, disponible, archivos, ultimoRegistro }] }
    async leer({ desdeMs, hastaMs, servicio }) {
        const fuentes = this.fuentes.filter((f) => !servicio || f.servicio === servicio);
        const estado = [];
        const registros = [];
        await Promise.all(fuentes.map(async (fuente) => {
            const { disponible, archivos } = await this.directorio.archivosDe(fuente, desdeMs, hastaMs);
            let ultimo = null;
            for (const archivo of archivos) {
                for (const r of await this.leerArchivo(archivo, fuente.servicio)) {
                    if (r.ms >= desdeMs && r.ms <= hastaMs) registros.push(r);
                    if (!ultimo || r.ms > ultimo) ultimo = r.ms;
                }
            }
            estado.push({
                servicio: fuente.servicio,
                disponible,
                archivos: archivos.length,
                ultimoRegistro: ultimo ? new Date(ultimo).toISOString() : null
            });
        }));
        estado.sort((a, b) => a.servicio.localeCompare(b.servicio));
        return { registros, fuentes: estado };
    }
}

module.exports = { LogFileReader };
