// Fuentes de logs autorizadas (LOG_SOURCES) y listado seguro de sus archivos.
// - Solo se leen directorios configurados que estén dentro de LOG_ROOT: no hay traversal,
//   ni siquiera mediante enlaces simbólicos (se resuelven con realpath).
// - Archivos de Winston: application-AAAA-MM-DD[.N].log[.gz] (fecha en UTC).
// Lo usan el lector en memoria (FileLogStore) y el ingestor hacia MongoDB.
const { readdir, realpath } = require('node:fs/promises');
const { join, resolve, sep } = require('node:path');
const { RETENCION_DIAS, DIA_MS } = require('../../domain/logRecord');

const ARCHIVO = /^application-(\d{4}-\d{2}-\d{2})(?:\.(\d+))?\.log(\.gz)?$/;

// LOG_SOURCES="api-gateway=/logs/gateway/api-gateway,auth=/logs/auth/auth"
function fuentesDesdeEntorno(texto, raiz) {
    const raizAbs = resolve(raiz);
    return String(texto || '')
        .split(',')
        .map((par) => par.trim())
        .filter(Boolean)
        .map((par) => {
            const [servicio, dir] = par.split('=');
            if (!/^[a-z][a-z0-9-]{1,40}$/.test(servicio || '') || !dir) throw new Error(`Fuente de logs inválida: ${par}`);
            const abs = resolve(dir);
            if (abs !== raizAbs && !abs.startsWith(raizAbs + sep)) throw new Error(`La fuente ${servicio} está fuera de LOG_ROOT`);
            return { servicio, dir: abs };
        });
}

class LogDirectory {
    /** @param {{ raiz: string, ahora?: () => number }} opciones */
    constructor({ raiz, ahora = () => Date.now() }) {
        this.raiz = resolve(raiz);
        this.ahora = ahora;
    }

    async directorioSeguro(dir) {
        // realpath resuelve enlaces simbólicos: el destino también debe quedar dentro de LOG_ROOT.
        const real = await realpath(dir);
        const raizReal = await realpath(this.raiz);
        if (real !== raizReal && !real.startsWith(raizReal + sep)) {
            throw new Error('Directorio de logs fuera de la raíz autorizada');
        }
        return real;
    }

    /**
     * Archivos de una fuente cuyo día (UTC) se cruza con [desdeMs, hastaMs] y sigue en retención.
     * @returns {Promise<{ disponible: boolean, archivos: Array<{ ruta, nombre, base, dia: number, gz: boolean }> }>}
     *   base: nombre sin ".gz" (un archivo rotado y comprimido conserva la identidad del original).
     */
    async archivosDe(fuente, desdeMs = 0, hastaMs = Infinity) {
        let entradas;
        try {
            const dir = await this.directorioSeguro(fuente.dir);
            entradas = (await readdir(dir, { withFileTypes: true })).map((e) => ({ e, dir }));
        } catch {
            return { disponible: false, archivos: [] };
        }
        const limiteRetencion = this.ahora() - (RETENCION_DIAS + 1) * DIA_MS;
        const archivos = [];
        for (const { e, dir } of entradas) {
            if (!e.isFile()) continue;
            const partes = ARCHIVO.exec(e.name);
            if (!partes) continue;
            const inicioDia = Date.parse(`${partes[1]}T00:00:00Z`);
            const finDia = inicioDia + DIA_MS;
            if (finDia < desdeMs || inicioDia > hastaMs || finDia < limiteRetencion) continue;
            const gz = Boolean(partes[3]);
            archivos.push({
                ruta: join(dir, e.name),
                nombre: e.name,
                base: gz ? e.name.slice(0, -3) : e.name,
                dia: inicioDia,
                gz
            });
        }
        // Orden estable: por nombre base y, para el mismo base, primero el activo y luego el .gz.
        archivos.sort((a, b) => a.base.localeCompare(b.base) || Number(a.gz) - Number(b.gz));
        return { disponible: true, archivos };
    }
}

module.exports = { fuentesDesdeEntorno, LogDirectory, ARCHIVO };
