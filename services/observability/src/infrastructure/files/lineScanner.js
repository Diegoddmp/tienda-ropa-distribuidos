// Recorre las líneas COMPLETAS (terminadas en \n) de un archivo de log, con su posición en bytes.
// - Archivo activo: se lee desde `inicio` (lectura incremental).
// - Archivo .gz: se descomprime desde el principio y se omiten las líneas antes de `omitirAntesDe`
//   (las posiciones son del contenido descomprimido, que es idéntico al archivo original).
// Una línea sin \n final (escritura en curso) no se entrega: se leerá completa la próxima vez.
const { createReadStream } = require('node:fs');
const { createGunzip } = require('node:zlib');

/**
 * @param {import('node:stream').Readable} stream
 * @param {{ inicio?: number, omitirAntesDe?: number }} opciones
 * @param {(linea: string, offset: number) => void} alLeer
 * @returns {Promise<{ fin: number, completo: boolean }>} fin: byte siguiente a la última línea
 *   completa; completo: false si la lectura falló (por ejemplo, un .gz a medio escribir)
 */
function escanearLineas(stream, { inicio = 0, omitirAntesDe = 0 }, alLeer) {
    return new Promise((resolver) => {
        let resto = Buffer.alloc(0);
        let base = inicio; // posición absoluta del primer byte de `resto`
        stream.on('data', (trozo) => {
            const datos = resto.length ? Buffer.concat([resto, trozo]) : trozo;
            let desde = 0;
            let salto = datos.indexOf(0x0a, desde);
            while (salto !== -1) {
                const offset = base + desde;
                if (offset >= omitirAntesDe) alLeer(datos.subarray(desde, salto).toString('utf8'), offset);
                desde = salto + 1;
                salto = datos.indexOf(0x0a, desde);
            }
            base += desde;
            resto = datos.subarray(desde);
        });
        // Nunca se retrocede respecto a lo ya procesado (omitirAntesDe).
        const fin = () => Math.max(base, omitirAntesDe);
        stream.on('error', () => resolver({ fin: fin(), completo: false }));
        stream.on('end', () => resolver({ fin: fin(), completo: true }));
    });
}

// Abre el archivo (plano desde `inicio`, o .gz descomprimido completo).
function abrirArchivo({ ruta, gz }, inicio = 0, tamano) {
    if (gz) {
        const entrada = createReadStream(ruta);
        const gunzip = createGunzip();
        entrada.on('error', (e) => gunzip.destroy(e));
        return entrada.pipe(gunzip);
    }
    return createReadStream(ruta, { start: inicio, ...(tamano !== undefined && { end: tamano - 1 }) });
}

/**
 * Lee las líneas nuevas de un archivo. Para .gz, `desde` indica cuántos bytes descomprimidos
 * ya se procesaron (se omiten). Devuelve { fin, completo } como escanearLineas.
 */
async function leerLineasDesde(archivo, desde, alLeer, tamano) {
    if (!archivo.gz && tamano !== undefined && tamano <= desde) return { fin: desde, completo: true };
    const stream = abrirArchivo(archivo, archivo.gz ? 0 : desde, archivo.gz ? undefined : tamano);
    return escanearLineas(stream, archivo.gz ? { inicio: 0, omitirAntesDe: desde } : { inicio: desde }, alLeer);
}

module.exports = { escanearLineas, leerLineasDesde };
