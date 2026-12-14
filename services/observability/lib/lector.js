// Lector de los archivos JSON reales de Winston (application-AAAA-MM-DD[.N].log[.gz]).
// - Solo lee directorios autorizados (LOG_SOURCES) que estén dentro de LOG_ROOT: no hay traversal.
// - Tolera líneas incompletas o dañadas, archivos ausentes y rotación concurrente.
// - Los archivos .gz rotados no cambian: se guardan en caché. El archivo activo se lee
//   de forma incremental desde el último byte procesado.
// - Solo devuelve campos permitidos de cada registro, nunca el archivo completo.
const { createReadStream } = require('node:fs');
const { readdir, stat, realpath } = require('node:fs/promises');
const { join, resolve, sep } = require('node:path');
const { createInterface } = require('node:readline');
const { createGunzip } = require('node:zlib');

const ARCHIVO = /^application-(\d{4}-\d{2}-\d{2})(?:\.(\d+))?\.log(\.gz)?$/;
const RETENCION_DIAS = 14;
const MAX_REGISTROS_EN_CACHE = 400_000;
const NIVELES = ['error', 'warn', 'info', 'http', 'debug'];

// Campos que se exponen. Los logs ya excluyen credenciales, tokens y cuerpos.
const CAMPOS = [
    'timestamp', 'level', 'service', 'type', 'event', 'message', 'method', 'path', 'status',
    'durationMs', 'requestId', 'upstream', 'operation', 'dependency', 'migration',
    'paymentStatus', 'paymentMethod', 'cardBrand', 'orderStatus', 'itemCount', 'variantId',
    'productId', 'variantCount', 'changed', 'attempt', 'authenticated', 'code', 'port', 'total'
];

function limpiar(objeto, servicioPorDefecto) {
    if (!objeto || typeof objeto !== 'object' || typeof objeto.timestamp !== 'string') return null;
    const ms = Date.parse(objeto.timestamp);
    if (!Number.isFinite(ms) || !NIVELES.includes(objeto.level)) return null;
    const registro = { ms };
    for (const campo of CAMPOS) {
        const valor = objeto[campo];
        if (valor === undefined || valor === null) continue;
        if (typeof valor === 'string') registro[campo] = valor.slice(0, 300);
        else if (typeof valor === 'number' || typeof valor === 'boolean') registro[campo] = valor;
    }
    registro.service = registro.service || servicioPorDefecto;
    return registro;
}

function parsearLinea(linea, servicio) {
    if (!linea || linea[0] !== '{') return null;
    try {
        return limpiar(JSON.parse(linea), servicio);
    } catch {
        return null; // línea incompleta (escritura en curso) o dañada
    }
}

async function leerLineas(stream, servicio, destino) {
    const lineas = createInterface({ input: stream, crlfDelay: Infinity });
    for await (const linea of lineas) {
        const registro = parsearLinea(linea.trim(), servicio);
        if (registro) destino.push(registro);
    }
}

class LectorLogs {
    // fuentes: [{ servicio, dir }]
    constructor({ raiz, fuentes, ahora = () => Date.now() }) {
        this.raiz = resolve(raiz);
        this.fuentes = fuentes;
        this.ahora = ahora;
        this.cache = new Map(); // ruta → { mtimeMs, size, offset, registros, gz }
        this.enCurso = new Map(); // ruta → promesa: consultas concurrentes no leen dos veces lo mismo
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

    // Lista los archivos de una fuente dentro del rango de fechas (por nombre, en días UTC).
    async archivosDe(fuente, desdeMs, hastaMs) {
        let dir;
        try {
            dir = await this.directorioSeguro(fuente.dir);
        } catch {
            return { disponible: false, archivos: [] };
        }
        let entradas;
        try {
            entradas = await readdir(dir, { withFileTypes: true });
        } catch {
            return { disponible: false, archivos: [] };
        }
        const limiteRetencion = this.ahora() - (RETENCION_DIAS + 1) * 86_400_000;
        const archivos = [];
        for (const entrada of entradas) {
            if (!entrada.isFile()) continue;
            const partes = ARCHIVO.exec(entrada.name);
            if (!partes) continue;
            const inicioDia = Date.parse(`${partes[1]}T00:00:00Z`);
            const finDia = inicioDia + 86_400_000;
            if (finDia < desdeMs || inicioDia > hastaMs || finDia < limiteRetencion) continue;
            archivos.push({ ruta: join(dir, entrada.name), gz: Boolean(partes[3]) });
        }
        return { disponible: true, archivos };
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

    async leerArchivoSinBloqueo({ ruta, gz }, servicio) {
        let info;
        try {
            info = await stat(ruta);
        } catch {
            this.cache.delete(ruta); // rotado o eliminado mientras se consultaba
            return [];
        }
        const previo = this.cache.get(ruta);

        if (gz) {
            if (previo && previo.mtimeMs === info.mtimeMs && previo.size === info.size) return previo.registros;
            const registros = [];
            try {
                const entrada = createReadStream(ruta);
                const gunzip = createGunzip();
                entrada.on('error', (e) => gunzip.destroy(e));
                await leerLineas(entrada.pipe(gunzip), servicio, registros);
            } catch {
                // gzip incompleto (rotación en curso): se usa lo leído y se reintenta la próxima vez
                return registros;
            }
            this.guardar(ruta, { mtimeMs: info.mtimeMs, size: info.size, registros });
            return registros;
        }

        // Archivo activo: lectura incremental desde el último byte de línea completa.
        let registros = [];
        let offset = 0;
        if (previo && !previo.gz && info.size >= previo.offset) {
            if (info.size === previo.offset) return previo.registros;
            registros = previo.registros;
            offset = previo.offset;
        }
        const nuevos = [];
        const fin = await this.leerDesde(ruta, offset, info.size, servicio, nuevos);
        registros = registros.concat(nuevos);
        this.guardar(ruta, { mtimeMs: info.mtimeMs, size: info.size, offset: fin, registros, gz: false });
        return registros;
    }

    // Lee [inicio, tamaño) y devuelve el byte siguiente a la última línea completa.
    leerDesde(ruta, inicio, tamano, servicio, destino) {
        return new Promise((resolver) => {
            if (tamano <= inicio) return resolver(inicio);
            const stream = createReadStream(ruta, { start: inicio, end: tamano - 1 });
            let resto = Buffer.alloc(0);
            let recibidos = 0;
            // Posición del primer byte que aún no forma una línea completa.
            const procesado = () => inicio + recibidos - resto.length;
            stream.on('data', (trozo) => {
                recibidos += trozo.length;
                const datos = Buffer.concat([resto, trozo]);
                const ultimo = datos.lastIndexOf(0x0a);
                if (ultimo === -1) {
                    resto = datos;
                    return;
                }
                const completas = datos.subarray(0, ultimo).toString('utf8').split('\n');
                for (const linea of completas) {
                    const registro = parsearLinea(linea.trim(), servicio);
                    if (registro) destino.push(registro);
                }
                resto = datos.subarray(ultimo + 1);
            });
            stream.on('error', () => resolver(procesado()));
            stream.on('end', () => resolver(procesado()));
        });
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

    // Devuelve { registros (sin ordenar), fuentes: [{ servicio, disponible, archivos }] }
    async leer({ desdeMs, hastaMs, servicio }) {
        const fuentes = this.fuentes.filter((f) => !servicio || f.servicio === servicio);
        const estado = [];
        const registros = [];
        await Promise.all(fuentes.map(async (fuente) => {
            const { disponible, archivos } = await this.archivosDe(fuente, desdeMs, hastaMs);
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

module.exports = { LectorLogs, fuentesDesdeEntorno, parsearLinea, NIVELES, RETENCION_DIAS };
