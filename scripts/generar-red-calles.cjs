// Genera la red de calles de Quito para Sales a partir de OpenStreetMap.
//
// 1. Descarga (una vez) las vías por donde puede ir una moto, con Overpass:
//      node scripts/generar-red-calles.cjs --descargar
//    o usa un JSON ya descargado:
//      node scripts/generar-red-calles.cjs ruta/al/quito.json
// 2. Escribe services/sales/data/quito-calles.bin: un grafo compacto (nodos con lat/lng y aristas
//    dirigidas con el tiempo en segundos). Sales lo carga al arrancar y corre Dijkstra sobre él.
//
// Respeta los sentidos únicos (oneway, redondeles) y solo deja la parte de la red donde desde
// cualquier calle se puede llegar a cualquier otra (componente fuertemente conexa más grande).
// Datos © colaboradores de OpenStreetMap, licencia ODbL.
const fs = require('node:fs');
const path = require('node:path');

const CAJA = { sur: -0.330, oeste: -78.600, norte: -0.040, este: -78.380 }; // Quito urbano y valles cercanos
const SALIDA = path.join(__dirname, '../services/sales/data/quito-calles.bin');

// km/h por tipo de vía. Nunca más de 20: es el máximo realista para una moto en Quito con tráfico.
const KMH = {
    motorway: 20, trunk: 20, primary: 20, secondary: 18, tertiary: 15,
    unclassified: 12, residential: 12, living_street: 8
};
const velocidad = (tipo) => KMH[tipo.replace('_link', '')] ?? 12;

async function descargar() {
    const tipos = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';
    const consulta = `[out:json][timeout:240];way["highway"~"^(${tipos})$"](${CAJA.sur},${CAJA.oeste},${CAJA.norte},${CAJA.este})->.w;.w out body qt;node(w.w);out skel qt;`;
    console.log('Descargando calles de OpenStreetMap (Overpass)...');
    const respuesta = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST', body: new URLSearchParams({ data: consulta }), headers: { 'User-Agent': 'tienda-ropa-distribuidos (proyecto universitario)' }
    });
    if (!respuesta.ok) throw new Error(`Overpass respondió ${respuesta.status}`);
    return respuesta.json();
}

function distanciaKm(a, b) {
    const dx = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
    return Math.hypot(b.lat - a.lat, dx) * 111.32;
}

// Tarjan iterativo: componente fuertemente conexa más grande.
function componenteMayor(n, salida) {
    const indice = new Int32Array(n).fill(-1), bajo = new Int32Array(n), enPila = new Uint8Array(n);
    const pila = [], componente = new Int32Array(n).fill(-1);
    let contador = 0, componentes = 0;
    const tamanos = [];
    for (let raiz = 0; raiz < n; raiz++) {
        if (indice[raiz] !== -1) continue;
        const llamadas = [[raiz, 0]];
        indice[raiz] = bajo[raiz] = contador++; pila.push(raiz); enPila[raiz] = 1;
        while (llamadas.length) {
            const marco = llamadas.at(-1);
            const [v, k] = marco;
            const vecinos = salida[v];
            if (k < vecinos.length) {
                marco[1]++;
                const w = vecinos[k];
                if (indice[w] === -1) {
                    indice[w] = bajo[w] = contador++; pila.push(w); enPila[w] = 1;
                    llamadas.push([w, 0]);
                } else if (enPila[w]) bajo[v] = Math.min(bajo[v], indice[w]);
            } else {
                llamadas.pop();
                if (llamadas.length) { const u = llamadas.at(-1)[0]; bajo[u] = Math.min(bajo[u], bajo[v]); }
                if (bajo[v] === indice[v]) {
                    let w, tamano = 0;
                    do { w = pila.pop(); enPila[w] = 0; componente[w] = componentes; tamano++; } while (w !== v);
                    tamanos.push(tamano); componentes++;
                }
            }
        }
    }
    const mayor = tamanos.indexOf(Math.max(...tamanos));
    return (v) => componente[v] === mayor;
}

async function main() {
    const argumento = process.argv[2];
    const datos = argumento === '--descargar' ? await descargar() : JSON.parse(fs.readFileSync(argumento, 'utf8'));
    const coordenadas = new Map();
    const vias = [];
    for (const e of datos.elements) {
        if (e.type === 'node') coordenadas.set(e.id, { lat: e.lat, lng: e.lon });
        else if (e.type === 'way') vias.push(e);
    }

    // Numera solo los nodos que usan las vías.
    const numero = new Map();
    const nodos = [];
    const id = (osm) => {
        if (!numero.has(osm)) { numero.set(osm, nodos.length); nodos.push(coordenadas.get(osm)); }
        return numero.get(osm);
    };
    const aristas = []; // [desde, hacia, segundos]
    for (const via of vias) {
        const t = via.tags ?? {};
        const kmh = velocidad(t.highway);
        const sentido = t.oneway === '-1' ? -1
            : ['yes', 'true', '1'].includes(t.oneway) || t.junction === 'roundabout' || t.highway === 'motorway' ? 1 : 0;
        const refs = via.nodes.filter((r) => coordenadas.has(r));
        for (let k = 1; k < refs.length; k++) {
            const a = id(refs[k - 1]), b = id(refs[k]);
            const segundos = (distanciaKm(nodos[a], nodos[b]) / kmh) * 3600;
            if (sentido >= 0) aristas.push([a, b, segundos]);
            if (sentido <= 0) aristas.push([b, a, segundos]);
        }
    }

    const salida = Array.from({ length: nodos.length }, () => []);
    for (const [a, b] of aristas) salida[a].push(b);
    const queda = componenteMayor(nodos.length, salida);

    // Renumera solo la componente mayor y arma la lista de adyacencia compacta (CSR).
    const nuevo = new Int32Array(nodos.length).fill(-1);
    let n = 0;
    for (let v = 0; v < nodos.length; v++) if (queda(v)) nuevo[v] = n++;
    const finales = aristas.filter(([a, b]) => nuevo[a] >= 0 && nuevo[b] >= 0).map(([a, b, s]) => [nuevo[a], nuevo[b], s]).sort((x, y) => x[0] - y[0]);
    const lat = new Int32Array(n), lng = new Int32Array(n);
    for (let v = 0; v < nodos.length; v++) if (nuevo[v] >= 0) { lat[nuevo[v]] = Math.round(nodos[v].lat * 1e6); lng[nuevo[v]] = Math.round(nodos[v].lng * 1e6); }
    const inicio = new Uint32Array(n + 1), destino = new Uint32Array(finales.length), decimas = new Uint32Array(finales.length);
    finales.forEach(([a, b, s], k) => { inicio[a + 1]++; destino[k] = b; decimas[k] = Math.max(1, Math.round(s * 10)); });
    for (let v = 0; v < n; v++) inicio[v + 1] += inicio[v];

    // Formato: "QCAL" + versión(u32) + n(u32) + m(u32), luego lat, lng, inicio, destino, decimas.
    const cabecera = Buffer.alloc(16);
    cabecera.write('QCAL', 0, 'ascii'); cabecera.writeUInt32LE(1, 4); cabecera.writeUInt32LE(n, 8); cabecera.writeUInt32LE(finales.length, 12);
    fs.mkdirSync(path.dirname(SALIDA), { recursive: true });
    fs.writeFileSync(SALIDA, Buffer.concat([cabecera, ...[lat, lng, inicio, destino, decimas].map((a) => Buffer.from(a.buffer))]));
    console.log(`Vías: ${vias.length}. Nodos: ${nodos.length} → ${n} conectados. Aristas: ${finales.length}.`);
    console.log(`Escrito ${path.relative(process.cwd(), SALIDA)} (${(fs.statSync(SALIDA).size / 1e6).toFixed(1)} MB).`);
}

main().catch((error) => { console.error(error); process.exit(1); });
