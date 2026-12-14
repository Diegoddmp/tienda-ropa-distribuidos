// Filtros, paginación y resumen calculados a partir de los registros reales.
// Criterios de conteo (documentados en docs/OBSERVABILIDAD.md):
// - "Solicitudes" se cuentan solo en el Gateway (evento request_completed) para no contar dos
//   veces la misma petición en los servicios internos. Se excluyen salud y Socket.IO.
// - "Respuestas fallidas" son solicitudes del Gateway con estado HTTP >= 400.
// - "Errores" y "advertencias" son registros de nivel error / warn de cualquier servicio
//   (fallos técnicos y rechazos controlados, respectivamente).
// - No son métricas de CPU/memoria ni trazas distribuidas completas.
const { AppError } = require('./http-errors');
const { NIVELES, RETENCION_DIAS } = require('./lector');
const { requestIdValido } = require('./request-context');

const HORA = 3_600_000;
const DIA = 24 * HORA;
const TIPOS = ['http', 'error', 'business', 'security', 'transaction', 'application'];

function fecha(valor, nombre) {
    if (valor === undefined || valor === '') return undefined;
    const ms = typeof valor === 'string' && valor.length <= 40 ? Date.parse(valor) : NaN;
    if (!Number.isFinite(ms)) throw new AppError(400, `La fecha '${nombre}' no es válida`, { action: 'Use formato ISO 8601.' });
    return ms;
}

function texto(valor, max, nombre) {
    if (valor === undefined || valor === '') return undefined;
    if (typeof valor !== 'string' || valor.length > max) throw new AppError(400, `El filtro '${nombre}' no es válido`);
    return valor;
}

// Valida y normaliza los filtros de la query. Rango por defecto: últimas 24 horas.
function leerFiltros(query, servicios, ahora = Date.now()) {
    const hastaMs = fecha(query.hasta, 'hasta') ?? ahora;
    const desdeMs = fecha(query.desde, 'desde') ?? hastaMs - DIA;
    if (desdeMs > hastaMs) throw new AppError(400, "La fecha 'desde' debe ser anterior a 'hasta'");
    if (hastaMs - desdeMs > (RETENCION_DIAS + 1) * DIA) {
        throw new AppError(400, `El rango máximo es de ${RETENCION_DIAS} días (retención de logs)`);
    }

    const servicio = texto(query.servicio, 40, 'servicio');
    if (servicio && !servicios.includes(servicio)) throw new AppError(400, 'Servicio desconocido');
    const nivel = texto(query.nivel, 10, 'nivel');
    if (nivel && !NIVELES.includes(nivel)) throw new AppError(400, 'Nivel desconocido');
    const tipo = texto(query.tipo, 20, 'tipo');
    if (tipo && !TIPOS.includes(tipo)) throw new AppError(400, 'Tipo desconocido');
    const evento = texto(query.evento, 80, 'evento');
    if (evento && !/^[a-z0-9_]+$/.test(evento)) throw new AppError(400, "El filtro 'evento' no es válido");
    const requestId = texto(query.requestId, 128, 'requestId');
    if (requestId && !requestIdValido(requestId)) throw new AppError(400, 'Request ID inválido');
    const q = texto(query.q, 100, 'q')?.toLowerCase();

    const pagina = query.pagina === undefined ? 1 : Number(query.pagina);
    const limite = query.limite === undefined ? 50 : Number(query.limite);
    if (!Number.isInteger(pagina) || pagina < 1 || pagina > 10_000) throw new AppError(400, 'Página inválida');
    if (!Number.isInteger(limite) || limite < 1 || limite > 200) throw new AppError(400, 'El límite debe estar entre 1 y 200');

    return { desdeMs, hastaMs, servicio, nivel, tipo, evento, requestId, q, pagina, limite };
}

function coincide(r, f) {
    if (f.nivel && r.level !== f.nivel) return false;
    if (f.tipo && r.type !== f.tipo) return false;
    if (f.evento && r.event !== f.evento) return false;
    if (f.requestId && r.requestId !== f.requestId) return false;
    if (f.q) {
        const campos = [r.message, r.event, r.path, r.requestId, r.operation].filter(Boolean).join(' ').toLowerCase();
        if (!campos.includes(f.q)) return false;
    }
    return true;
}

function publico(r) {
    const { ms: _ms, ...resto } = r;
    return resto;
}

function paginar(registros, f) {
    const filtrados = registros.filter((r) => coincide(r, f));
    // Más recientes primero; a igual instante, orden estable por servicio.
    filtrados.sort((a, b) => b.ms - a.ms || String(a.service).localeCompare(String(b.service)));
    const total = filtrados.length;
    const inicio = (f.pagina - 1) * f.limite;
    return {
        total,
        pagina: f.pagina,
        limite: f.limite,
        paginas: Math.max(1, Math.ceil(total / f.limite)),
        registros: filtrados.slice(inicio, inicio + f.limite).map(publico)
    };
}

function esSolicitudExterna(r) {
    if (r.service !== 'api-gateway' || r.event !== 'request_completed') return false;
    const path = r.path || '';
    return !(path === '/health' || path === '/health/ready' || path === '/socket.io/' || path === '/api/auth/health');
}

function percentil(ordenados, p) {
    if (!ordenados.length) return null;
    const i = Math.min(ordenados.length - 1, Math.ceil((p / 100) * ordenados.length) - 1);
    return ordenados[Math.max(0, i)];
}

function redondear(n) {
    return n === null || n === undefined ? null : Math.round(n * 10) / 10;
}

function tamanoIntervalo(rangoMs) {
    if (rangoMs <= 2 * HORA) return 5 * 60_000;
    if (rangoMs <= 12 * HORA) return 30 * 60_000;
    if (rangoMs <= 2 * DIA) return HORA;
    return 6 * HORA;
}

function contarPor(lista, clave) {
    const mapa = new Map();
    for (const r of lista) {
        const valor = clave(r);
        if (valor) mapa.set(valor, (mapa.get(valor) || 0) + 1);
    }
    return [...mapa].sort((a, b) => b[1] - a[1]).map(([nombre, total]) => ({ nombre, total }));
}

function resumir(registros, f, fuentes) {
    const enRango = registros.filter((r) => coincide(r, { ...f, nivel: undefined, tipo: undefined, evento: undefined }));
    const solicitudes = enRango.filter(esSolicitudExterna);
    const duraciones = solicitudes.map((r) => r.durationMs).filter((d) => typeof d === 'number').sort((a, b) => a - b);
    const fallidas = solicitudes.filter((r) => (r.status || 0) >= 400);

    const paso = tamanoIntervalo(f.hastaMs - f.desdeMs);
    const inicio = Math.floor(f.desdeMs / paso) * paso;
    const cubos = Math.min(400, Math.ceil((f.hastaMs - inicio + 1) / paso));
    const serie = Array.from({ length: cubos }, (_, i) => ({
        inicio: new Date(inicio + i * paso).toISOString(),
        solicitudes: 0, fallidas: 0, errores: 0, advertencias: 0, _suma: 0, _n: 0
    }));
    const cubo = (ms) => serie[Math.min(cubos - 1, Math.max(0, Math.floor((ms - inicio) / paso)))];
    for (const r of enRango) {
        const c = cubo(r.ms);
        if (r.level === 'error') c.errores++;
        if (r.level === 'warn') c.advertencias++;
        if (esSolicitudExterna(r)) {
            c.solicitudes++;
            if ((r.status || 0) >= 400) c.fallidas++;
            if (typeof r.durationMs === 'number') { c._suma += r.durationMs; c._n++; }
        }
    }

    const porNivel = Object.fromEntries(NIVELES.map((n) => [n, 0]));
    for (const r of enRango) porNivel[r.level]++;

    const servicios = new Map();
    for (const r of enRango) {
        const s = servicios.get(r.service) || { servicio: r.service, registros: 0, errores: 0, advertencias: 0 };
        s.registros++;
        if (r.level === 'error') s.errores++;
        if (r.level === 'warn') s.advertencias++;
        servicios.set(r.service, s);
    }

    const rutas = new Map();
    for (const r of solicitudes) {
        const clave = `${r.method || ''} ${r.path || ''}`.trim();
        const ruta = rutas.get(clave) || { ruta: clave, total: 0, fallidas: 0, _suma: 0, _n: 0 };
        ruta.total++;
        if ((r.status || 0) >= 400) ruta.fallidas++;
        if (typeof r.durationMs === 'number') { ruta._suma += r.durationMs; ruta._n++; }
        rutas.set(clave, ruta);
    }

    const estados = { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 };
    for (const r of solicitudes) {
        const familia = `${Math.floor((r.status || 0) / 100)}xx`;
        if (Object.hasOwn(estados, familia)) estados[familia]++;
    }

    return {
        rango: { desde: new Date(f.desdeMs).toISOString(), hasta: new Date(f.hastaMs).toISOString(), intervaloMs: paso },
        totales: {
            registros: enRango.length,
            solicitudes: solicitudes.length,
            respuestasFallidas: fallidas.length,
            tasaFallos: solicitudes.length ? redondear((fallidas.length / solicitudes.length) * 100) : 0,
            errores: porNivel.error,
            advertencias: porNivel.warn
        },
        latencia: {
            promedioMs: duraciones.length ? redondear(duraciones.reduce((a, b) => a + b, 0) / duraciones.length) : null,
            p50Ms: redondear(percentil(duraciones, 50)),
            p95Ms: redondear(percentil(duraciones, 95)),
            maximaMs: redondear(duraciones.at(-1) ?? null)
        },
        estadosHttp: estados,
        porNivel,
        porServicio: [...servicios.values()].sort((a, b) => a.servicio.localeCompare(b.servicio)),
        serie: serie.map(({ _suma, _n, ...c }) => ({ ...c, latenciaPromedioMs: _n ? redondear(_suma / _n) : null })),
        rutas: [...rutas.values()]
            .sort((a, b) => b.total - a.total)
            .slice(0, 10)
            .map(({ _suma, _n, ...r }) => ({ ...r, promedioMs: _n ? redondear(_suma / _n) : null })),
        negocio: contarPor(enRango.filter((r) => r.type === 'business'), (r) => r.event).slice(0, 12),
        seguridad: contarPor(enRango.filter((r) => r.type === 'security'), (r) => r.event).slice(0, 12),
        fuentes
    };
}

module.exports = { leerFiltros, paginar, resumir, esSolicitudExterna, TIPOS };
