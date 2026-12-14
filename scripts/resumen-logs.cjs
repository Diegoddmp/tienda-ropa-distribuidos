const { createReadStream } = require('node:fs');
const { readdir, stat } = require('node:fs/promises');
const { join } = require('node:path');
const { createInterface } = require('node:readline');
const { createGunzip } = require('node:zlib');

const levels = ['error', 'warn', 'info', 'http', 'debug'];
const counts = Object.fromEntries(levels.map(level => [level, 0]));
let omitted = 0;

async function countLines(input) {
    const lines = createInterface({ input, crlfDelay: Infinity });
    for await (const line of lines) {
        if (!line.trim()) continue;
        try {
            const { level } = JSON.parse(line);
            if (Object.hasOwn(counts, level)) counts[level]++;
            else omitted++;
        } catch {
            omitted++;
        }
    }
}

async function countPath(path) {
    if (path === '-') return countLines(process.stdin);
    if ((await stat(path)).isDirectory()) {
        for (const entry of await readdir(path, { withFileTypes: true })) {
            // Los errores ya están en application-*, por lo que se cuentan una sola vez.
            if (entry.isFile() && /^application-.*\.log(?:\.\d+)?(?:\.gz)?$/.test(entry.name)) {
                await countPath(join(path, entry.name));
            }
        }
        return;
    }

    const input = createReadStream(path);
    if (!path.endsWith('.gz')) return countLines(input);
    const decompressed = createGunzip();
    input.on('error', error => decompressed.destroy(error));
    input.pipe(decompressed);
    return countLines(decompressed);
}

async function main() {
    const inputs = process.argv.slice(2);
    for (const input of inputs.length ? inputs : ['-']) await countPath(input);
    console.log(JSON.stringify({ levels: counts, omitted }, null, 2));
}

main().catch(() => {
    console.error('No se pudo leer uno de los archivos o directorios de logs.');
    process.exitCode = 1;
});
