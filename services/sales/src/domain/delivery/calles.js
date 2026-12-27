// Calles REALES de Quito y camino más corto con Dijkstra.
//
// La red sale de OpenStreetMap (scripts/generar-red-calles.cjs → data/quito-calles.bin):
// ~196 000 puntos de calle unidos por ~381 000 tramos dirigidos. Cada tramo pesa el TIEMPO que tarda
// la moto según el tipo de vía (avenidas 20 km/h, calles de barrio 12 km/h; nunca más de 20) y
// respeta los sentidos únicos y los redondeles. La moto solo avanza por esos tramos: nunca cruza
// manzanas, parques ni edificios. Datos © colaboradores de OpenStreetMap (ODbL).
//
// Es determinista: el mismo origen y destino dan siempre la misma ruta en cualquier réplica.
const fs = require('node:fs');
const path = require('node:path');
const { distanciaKm } = require('./ruta');

const ARCHIVO = path.join(__dirname, '../../../data/quito-calles.bin');
const CELDA = 0.002; // grados por celda del índice espacial (~220 m)
const KMH_ACCESO = 8; // de la puerta de la casa a la calle más cercana
const CACHE_MAXIMO = 3000;
const MAX_ACCESO_KM = 1; // si la calle más cercana está más lejos, el punto está fuera de la red

let red = null;
const cache = new Map();

/** Carga el grafo una sola vez (formato en scripts/generar-red-calles.cjs). */
function cargarRed() {
    if (red) return red;
    const datos = fs.readFileSync(ARCHIVO);
    if (datos.toString('ascii', 0, 4) !== 'QCAL') throw new Error(`${ARCHIVO} no es una red de calles válida`);
    const n = datos.readUInt32LE(8), m = datos.readUInt32LE(12);
    const copia = new Uint8Array(datos.subarray(16)).buffer; // alineado para los arreglos tipados
    let desplazamiento = 0;
    const tomar = (Tipo, cantidad) => { const a = new Tipo(copia, desplazamiento, cantidad); desplazamiento += cantidad * 4; return a; };
    const lat = tomar(Int32Array, n), lng = tomar(Int32Array, n);
    const inicio = tomar(Uint32Array, n + 1), destino = tomar(Uint32Array, m), decimas = tomar(Uint32Array, m);

    // Índice espacial: qué nodos hay en cada celda, para encontrar la calle más cercana a una casa.
    const celdas = new Map();
    for (let v = 0; v < n; v++) {
        const clave = `${Math.floor(lat[v] / 1e6 / CELDA)},${Math.floor(lng[v] / 1e6 / CELDA)}`;
        if (!celdas.has(clave)) celdas.set(clave, []);
        celdas.get(clave).push(v);
    }
    red = {
        n, m, lat, lng, inicio, destino, decimas, celdas,
        // Memoria de Dijkstra reutilizable: `marca` evita borrar los arreglos en cada búsqueda.
        costo: new Float64Array(n), previo: new Int32Array(n), marca: new Uint32Array(n), cerrado: new Uint32Array(n), vuelta: 0
    };
    return red;
}

const punto = (v) => ({ lat: red.lat[v] / 1e6, lng: red.lng[v] / 1e6 });

/** Nodo de calle más cercano a un lugar (busca en anillos de celdas cada vez más grandes). */
function calleMasCercana({ lat, lng }) {
    const ci = Math.floor(lat / CELDA), cj = Math.floor(lng / CELDA);
    let mejor = -1, menor = Infinity;
    for (let radio = 0; radio <= 10; radio++) {
        for (let di = -radio; di <= radio; di++) {
            for (let dj = -radio; dj <= radio; dj++) {
                if (Math.max(Math.abs(di), Math.abs(dj)) !== radio) continue; // solo el borde del anillo
                for (const v of red.celdas.get(`${ci + di},${cj + dj}`) ?? []) {
                    const d = (red.lat[v] / 1e6 - lat) ** 2 + (red.lng[v] / 1e6 - lng) ** 2;
                    if (d < menor) { menor = d; mejor = v; }
                }
            }
        }
        // Lo encontrado ya está más cerca que cualquier nodo del siguiente anillo.
        if (mejor !== -1 && Math.sqrt(menor) <= radio * CELDA) break;
    }
    return mejor;
}

/**
 * Dijkstra desde `fuente`. Se detiene en cuanto cierra todos los `objetivos`.
 * Deja en red.previo el árbol de esta vuelta; devuelve una función nodo → segundos.
 */
function dijkstra(fuente, objetivos) {
    const { inicio, destino, decimas, costo, previo, marca, cerrado } = red;
    const vuelta = ++red.vuelta;
    const faltan = new Set(objetivos);
    // Montículo binario mínimo en dos arreglos paralelos (costo, nodo).
    const hc = [], hv = [];
    const poner = (c, v) => {
        let i = hc.length; hc.push(c); hv.push(v);
        while (i > 0) { const p = (i - 1) >> 1; if (hc[p] <= hc[i]) break; [hc[p], hc[i]] = [hc[i], hc[p]]; [hv[p], hv[i]] = [hv[i], hv[p]]; i = p; }
    };
    const sacar = () => {
        const c = hc[0], v = hv[0], uc = hc.pop(), uv = hv.pop();
        if (hc.length) {
            hc[0] = uc; hv[0] = uv;
            for (let i = 0; ;) {
                const a = 2 * i + 1, b = a + 1; let m = i;
                if (a < hc.length && hc[a] < hc[m]) m = a;
                if (b < hc.length && hc[b] < hc[m]) m = b;
                if (m === i) break;
                [hc[m], hc[i]] = [hc[i], hc[m]]; [hv[m], hv[i]] = [hv[i], hv[m]]; i = m;
            }
        }
        return [c, v];
    };
    marca[fuente] = vuelta; costo[fuente] = 0; previo[fuente] = -1;
    poner(0, fuente);
    while (hc.length && faltan.size) {
        const [c, v] = sacar();
        if (cerrado[v] === vuelta) continue;
        cerrado[v] = vuelta;
        faltan.delete(v);
        for (let k = inicio[v]; k < inicio[v + 1]; k++) {
            const w = destino[k], nuevo = c + decimas[k];
            if (marca[w] !== vuelta || nuevo < costo[w]) {
                marca[w] = vuelta; costo[w] = nuevo; previo[w] = v;
                poner(nuevo, w);
            }
        }
    }
    return (v) => (cerrado[v] === vuelta ? costo[v] / 10 : Infinity);
}

function reconstruir(objetivo) {
    const nodos = [];
    for (let v = objetivo; v !== -1; v = red.previo[v]) nodos.push(v);
    return nodos.reverse().map(punto);
}

// Douglas-Peucker: quita puntos casi alineados (menos de ~3 m de desvío) para mandar menos datos al mapa.
function simplificar(puntos, tolerancia = 0.00003) {
    if (puntos.length < 3) return puntos;
    const a = puntos[0], b = puntos.at(-1);
    const dx = b.lng - a.lng, dy = b.lat - a.lat, largo = Math.hypot(dx, dy) || 1e-12;
    let maximo = 0, indice = 0;
    for (let k = 1; k < puntos.length - 1; k++) {
        const p = puntos[k];
        const d = Math.abs(dy * (p.lng - a.lng) - dx * (p.lat - a.lat)) / largo;
        if (d > maximo) { maximo = d; indice = k; }
    }
    if (maximo <= tolerancia) return [a, b];
    return [...simplificar(puntos.slice(0, indice + 1), tolerancia).slice(0, -1), ...simplificar(puntos.slice(indice), tolerancia)];
}

const valido = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng);
const largo = (puntos) => puntos.slice(1).reduce((s, p, k) => s + distanciaKm(puntos[k], p), 0);

function enLineaRecta(origen, destino) {
    const km = distanciaKm(origen, destino);
    return { puntos: [{ lat: origen.lat, lng: origen.lng }, { lat: destino.lat, lng: destino.lng }], km, minutos: (km / 12) * 60 };
}

/**
 * Camino más corto (en tiempo) por las calles: casa → calle más cercana → Dijkstra → calle → casa.
 * @returns {{ puntos: {lat,lng}[], km: number, minutos: number }} minutos REALES, sin acelerar.
 */
function caminoMasCorto(origen, destino) {
    // Entregas muy antiguas pueden no tener punto de salida guardado: sin coordenadas no hay calle que recorrer.
    if (!valido(origen) || !valido(destino)) return { puntos: [origen, destino].filter(Boolean), km: 0, minutos: 0 };
    const clave = `${origen.lat.toFixed(5)},${origen.lng.toFixed(5)}>${destino.lat.toFixed(5)},${destino.lng.toFixed(5)}`;
    if (cache.has(clave)) return cache.get(clave);
    cargarRed();
    const a = calleMasCercana(origen), b = calleMasCercana(destino);
    const lejos = (v, p) => v === -1 || distanciaKm(punto(v), p) > MAX_ACCESO_KM;
    // Fuera de Quito (o sin calle cerca) no hay red que recorrer: se va en línea recta.
    if (lejos(a, origen) || lejos(b, destino)) return enLineaRecta(origen, destino);
    const segundos = dijkstra(a, [b])(b);
    if (!Number.isFinite(segundos)) return enLineaRecta(origen, destino);
    const calle = reconstruir(b);
    const completo = [{ lat: origen.lat, lng: origen.lng }, ...calle, { lat: destino.lat, lng: destino.lng }];
    const acceso = distanciaKm(origen, calle[0]) + distanciaKm(calle.at(-1), destino);
    const resultado = Object.freeze({ puntos: simplificar(completo), km: largo(completo), minutos: segundos / 60 + (acceso / KMH_ACCESO) * 60 });
    if (cache.size >= CACHE_MAXIMO) cache.delete(cache.keys().next().value);
    cache.set(clave, resultado);
    return resultado;
}

/** Minutos entre cada par de lugares: un Dijkstra por origen que se detiene al cerrar todos los destinos. */
function matrizDeTiempos(lugares) {
    cargarRed();
    const nodos = lugares.map(calleMasCercana);
    return lugares.map((_, i) => {
        const segundos = dijkstra(nodos[i], nodos);
        return lugares.map((__, j) => (i === j ? 0 : segundos(nodos[j]) / 60));
    });
}

/**
 * Orden ÓPTIMO de las paradas (problema del viajante) con programación dinámica de Held-Karp:
 * con los tiempos de Dijkstra entre cada par, elige el recorrido desde `inicio` por todas las casas
 * (y de vuelta a la tienda) que menos tarda entre TODAS las combinaciones. Exacto para pocas paradas.
 * @param regreso a dónde vuelve al final (la tienda); por defecto, el mismo inicio.
 * @returns índices de `destinos` en el orden de entrega.
 */
function ordenOptimo(inicio, destinos, regreso = inicio) {
    const n = destinos.length;
    if (n <= 1) return destinos.map((_, k) => k);
    const t = matrizDeTiempos([inicio, ...destinos, regreso]); // 0 = inicio, n+1 = regreso
    const todos = (1 << n) - 1;
    const mejor = Array.from({ length: 1 << n }, () => new Array(n).fill(Infinity));
    const desde = Array.from({ length: 1 << n }, () => new Array(n).fill(-1));
    for (let k = 0; k < n; k++) mejor[1 << k][k] = t[0][k + 1];
    for (let mascara = 1; mascara <= todos; mascara++) {
        for (let k = 0; k < n; k++) {
            if (!(mascara & (1 << k)) || mejor[mascara][k] === Infinity) continue;
            for (let s = 0; s < n; s++) {
                if (mascara & (1 << s)) continue;
                const siguiente = mascara | (1 << s), valor = mejor[mascara][k] + t[k + 1][s + 1];
                if (valor < mejor[siguiente][s]) { mejor[siguiente][s] = valor; desde[siguiente][s] = k; }
            }
        }
    }
    const final = (k) => mejor[todos][k] + t[k + 1][n + 1];
    let ultimo = 0;
    for (let k = 1; k < n; k++) if (final(k) < final(ultimo)) ultimo = k;
    const orden = [];
    for (let mascara = todos, k = ultimo; k !== -1;) {
        orden.unshift(k);
        const previo = desde[mascara][k];
        mascara &= ~(1 << k);
        k = previo;
    }
    return orden;
}

/** Para pruebas: la red cargada y el nodo de calle más cercano. */
const redDeCalles = () => cargarRed();
const nodoMasCercano = (p) => (cargarRed(), calleMasCercana(p));

module.exports = { caminoMasCorto, ordenOptimo, matrizDeTiempos, redDeCalles, nodoMasCercano };
