// Resumen de observabilidad (dominio puro).
// Criterios de conteo (documentados en docs/LOGS_Y_OBSERVABILIDAD.md):
// - "Solicitudes" se cuentan solo en el Gateway (evento request_completed) para no contar dos
//   veces la misma petición en los servicios internos. Se excluyen salud y Socket.IO.
// - "Respuestas fallidas" son solicitudes del Gateway con estado HTTP >= 400.
// - "Errores" y "advertencias" son registros de nivel error / warn de cualquier servicio.
//
// El cálculo se divide en dos pasos para que todos los almacenes den EXACTAMENTE el mismo JSON:
//   1. Cada LogStore produce "agregados" (conteos agrupados). FileLogStore los calcula en memoria
//      con agregarRegistros(); MongoLogStore con un pipeline de agregación.
//   2. construirResumen() ordena, recorta, redondea y da la forma final de la respuesta.
const { NIVELES, esSolicitudExterna } = require('./logRecord');

const HORA = 3_600_000;
const DIA = 24 * HORA;
const MAX_CUBOS = 400;

function tamanoIntervalo(rangoMs) {
    if (rangoMs <= 2 * HORA) return 5 * 60_000;
    if (rangoMs <= 12 * HORA) return 30 * 60_000;
    if (rangoMs <= 2 * DIA) return HORA;
    return 6 * HORA;
}

// Intervalos de la serie temporal para un rango: { paso, inicio, cubos }.
function planIntervalos(desdeMs, hastaMs) {
    const paso = tamanoIntervalo(hastaMs - desdeMs);
    const inicio = Math.floor(desdeMs / paso) * paso;
    const cubos = Math.min(MAX_CUBOS, Math.ceil((hastaMs - inicio + 1) / paso));
    return { paso, inicio, cubos };
}

function indiceCubo(ms, { paso, inicio, cubos }) {
    return Math.min(cubos - 1, Math.max(0, Math.floor((ms - inicio) / paso)));
}

function familiaHttp(status) {
    return `${Math.floor((status || 0) / 100)}xx`;
}

function percentil(ordenados, p) {
    if (!ordenados.length) return null;
    const i = Math.min(ordenados.length - 1, Math.ceil((p / 100) * ordenados.length) - 1);
    return ordenados[Math.max(0, i)];
}

function redondear(n) {
    return n === null || n === undefined ? null : Math.round(n * 10) / 10;
}

function promedio(suma, n) {
    return n ? redondear(suma / n) : null;
}

// Mayor total primero; a igual total, por nombre (orden determinista en cualquier almacén).
function porTotalYNombre(clave) {
    return (a, b) => b.total - a.total || String(a[clave]).localeCompare(String(b[clave]));
}

function contarPor(lista, clave) {
    const mapa = new Map();
    for (const r of lista) {
        const valor = clave(r);
        if (valor) mapa.set(valor, (mapa.get(valor) || 0) + 1);
    }
    return [...mapa].map(([nombre, total]) => ({ nombre, total }));
}

/**
 * Paso 1 en memoria: agrega registros YA filtrados (rango, servicio, requestId y q).
 * @returns agregados con la misma forma que produce MongoLogStore.
 */
function agregarRegistros(registros, plan) {
    const ag = {
        registros: registros.length, solicitudes: 0, fallidas: 0,
        porNivel: {}, porServicio: [], serie: [], rutas: [], estados: {},
        duraciones: [], negocio: [], seguridad: []
    };
    const servicios = new Map();
    const cubos = new Map();
    const rutas = new Map();

    for (const r of registros) {
        ag.porNivel[r.level] = (ag.porNivel[r.level] || 0) + 1;

        const s = servicios.get(r.service) || { servicio: r.service, registros: 0, errores: 0, advertencias: 0 };
        s.registros++;
        if (r.level === 'error') s.errores++;
        if (r.level === 'warn') s.advertencias++;
        servicios.set(r.service, s);

        const indice = indiceCubo(r.ms, plan);
        const c = cubos.get(indice) || { indice, solicitudes: 0, fallidas: 0, errores: 0, advertencias: 0, suma: 0, n: 0 };
        cubos.set(indice, c);
        if (r.level === 'error') c.errores++;
        if (r.level === 'warn') c.advertencias++;

        if (!esSolicitudExterna(r)) continue;
        const fallida = (r.status || 0) >= 400;
        const conDuracion = typeof r.durationMs === 'number';
        ag.solicitudes++;
        if (fallida) ag.fallidas++;
        if (conDuracion) ag.duraciones.push(r.durationMs);
        c.solicitudes++;
        if (fallida) c.fallidas++;
        if (conDuracion) { c.suma += r.durationMs; c.n++; }

        const clave = `${r.method || ''} ${r.path || ''}`.trim();
        const ruta = rutas.get(clave) || { ruta: clave, total: 0, fallidas: 0, suma: 0, n: 0 };
        ruta.total++;
        if (fallida) ruta.fallidas++;
        if (conDuracion) { ruta.suma += r.durationMs; ruta.n++; }
        rutas.set(clave, ruta);

        const familia = familiaHttp(r.status);
        ag.estados[familia] = (ag.estados[familia] || 0) + 1;
    }

    ag.duraciones.sort((a, b) => a - b);
    ag.porServicio = [...servicios.values()];
    ag.serie = [...cubos.values()];
    ag.rutas = [...rutas.values()];
    ag.negocio = contarPor(registros.filter((r) => r.type === 'business'), (r) => r.event);
    ag.seguridad = contarPor(registros.filter((r) => r.type === 'security'), (r) => r.event);
    return ag;
}

/**
 * Paso 2: forma final de GET /api/logs/resumen a partir de los agregados de cualquier almacén.
 */
function construirResumen(ag, filtros, plan, fuentes) {
    const { paso, inicio, cubos } = plan;
    const serie = Array.from({ length: cubos }, (_, i) => ({
        inicio: new Date(inicio + i * paso).toISOString(),
        solicitudes: 0, fallidas: 0, errores: 0, advertencias: 0, suma: 0, n: 0
    }));
    for (const c of ag.serie) {
        const destino = serie[c.indice];
        if (!destino) continue;
        for (const k of ['solicitudes', 'fallidas', 'errores', 'advertencias', 'suma', 'n']) destino[k] += c[k] || 0;
    }

    const porNivel = Object.fromEntries(NIVELES.map((n) => [n, ag.porNivel[n] || 0]));
    const estadosHttp = { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 };
    for (const [familia, total] of Object.entries(ag.estados)) {
        if (Object.hasOwn(estadosHttp, familia)) estadosHttp[familia] += total;
    }
    const d = ag.duraciones;

    return {
        rango: { desde: new Date(filtros.desdeMs).toISOString(), hasta: new Date(filtros.hastaMs).toISOString(), intervaloMs: paso },
        totales: {
            registros: ag.registros,
            solicitudes: ag.solicitudes,
            respuestasFallidas: ag.fallidas,
            tasaFallos: ag.solicitudes ? redondear((ag.fallidas / ag.solicitudes) * 100) : 0,
            errores: porNivel.error,
            advertencias: porNivel.warn
        },
        latencia: {
            promedioMs: d.length ? redondear(d.reduce((a, b) => a + b, 0) / d.length) : null,
            p50Ms: redondear(percentil(d, 50)),
            p95Ms: redondear(percentil(d, 95)),
            maximaMs: redondear(d.at(-1) ?? null)
        },
        estadosHttp,
        porNivel,
        porServicio: [...ag.porServicio].sort((a, b) => a.servicio.localeCompare(b.servicio)),
        serie: serie.map(({ suma, n, ...c }) => ({ ...c, latenciaPromedioMs: promedio(suma, n) })),
        rutas: [...ag.rutas]
            .sort(porTotalYNombre('ruta'))
            .slice(0, 10)
            .map(({ suma, n, ...r }) => ({ ...r, promedioMs: promedio(suma, n) })),
        negocio: [...ag.negocio].sort(porTotalYNombre('nombre')).slice(0, 12),
        seguridad: [...ag.seguridad].sort(porTotalYNombre('nombre')).slice(0, 12),
        fuentes
    };
}

// Paginación común: { total, pagina, limite, paginas }.
function metaPagina(total, { pagina, limite }) {
    return { total, pagina, limite, paginas: Math.max(1, Math.ceil(total / limite)) };
}

module.exports = {
    HORA, DIA, planIntervalos, indiceCubo, tamanoIntervalo, percentil, redondear,
    agregarRegistros, construirResumen, metaPagina, familiaHttp
};
