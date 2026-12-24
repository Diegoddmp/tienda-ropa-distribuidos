// Construcción de consultas de MongoDB (funciones puras, probadas sin servidor).
// Reproducen la semántica de domain/logRecord.js y domain/logSummary.js:
//   - coincide()           → construirFiltro()
//   - esSolicitudExterna() → EXPR_EXTERNA
//   - agregarRegistros()   → pipelineResumen() + leerAgregados()
const { RUTAS_EXCLUIDAS, RETENCION_DIAS, DIA_MS } = require('../../domain/logRecord');

function escaparRegex(texto) {
    return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Filtro de `logs` equivalente a FileLogStore (rango + servicio + coincide()).
 * @param {{ conDetalle?: boolean }} opciones conDetalle=false ignora nivel, tipo y evento (resumen).
 */
function construirFiltro(f, { conDetalle = true } = {}) {
    const filtro = { timestamp: { $gte: new Date(f.desdeMs), $lte: new Date(f.hastaMs) } };
    if (f.servicio) filtro.service = f.servicio;
    if (conDetalle) {
        if (f.nivel) filtro.level = f.nivel;
        if (f.tipo) filtro.type = f.tipo;
        if (f.evento) filtro.event = f.evento;
    }
    if (f.requestId) filtro.requestId = f.requestId;
    // `_q` ya está en minúsculas y `f.q` también: búsqueda literal de subcadena.
    if (f.q) filtro._q = { $regex: escaparRegex(f.q) };
    return filtro;
}

// Opciones de find() para una página: más recientes primero; a igual instante, por servicio.
function opcionesPagina({ pagina, limite }, maxTimeMS) {
    return {
        sort: { timestamp: -1, service: 1 },
        skip: (pagina - 1) * limite,
        limit: limite,
        projection: { _id: 0, _q: 0 },
        maxTimeMS
    };
}

// ---- expresiones de agregación ----
const EXPR_EXTERNA = {
    $and: [
        { $eq: ['$service', 'api-gateway'] },
        { $eq: ['$event', 'request_completed'] },
        { $not: [{ $in: [{ $ifNull: ['$path', ''] }, RUTAS_EXCLUIDAS] }] }
    ]
};
const STATUS = { $cond: [{ $isNumber: '$status' }, '$status', 0] };
const EXPR_FALLIDA = { $gte: [STATUS, 400] };
const EXPR_CON_DURACION = { $isNumber: '$durationMs' };
const contarSi = (condicion) => ({ $sum: { $cond: [condicion, 1, 0] } });
const sumarDuracionSi = (condicion) => ({ $sum: { $cond: [condicion, '$durationMs', 0] } });
const y = (...condiciones) => ({ $and: condiciones });
const comoTexto = (campo) => ({ $toString: { $ifNull: [campo, ''] } });
const EVENTO_VALIDO = { $nin: [null, '', 0, false] };

function indiceCubo({ paso, inicio, cubos }) {
    return {
        $min: [cubos - 1, { $max: [0, { $floor: { $divide: [{ $subtract: [{ $toLong: '$timestamp' }, inicio] }, paso] } }] }]
    };
}

/** Pipeline del resumen: un $match (usa índices) y un $facet con todos los conteos. */
function pipelineResumen(f, plan) {
    return [
        { $match: construirFiltro(f, { conDetalle: false }) },
        {
            $facet: {
                totales: [{
                    $group: {
                        _id: null,
                        registros: { $sum: 1 },
                        solicitudes: contarSi(EXPR_EXTERNA),
                        fallidas: contarSi(y(EXPR_EXTERNA, EXPR_FALLIDA))
                    }
                }],
                niveles: [{ $group: { _id: '$level', total: { $sum: 1 } } }],
                servicios: [{
                    $group: {
                        _id: '$service',
                        registros: { $sum: 1 },
                        errores: contarSi({ $eq: ['$level', 'error'] }),
                        advertencias: contarSi({ $eq: ['$level', 'warn'] })
                    }
                }],
                serie: [{
                    $group: {
                        _id: indiceCubo(plan),
                        solicitudes: contarSi(EXPR_EXTERNA),
                        fallidas: contarSi(y(EXPR_EXTERNA, EXPR_FALLIDA)),
                        errores: contarSi({ $eq: ['$level', 'error'] }),
                        advertencias: contarSi({ $eq: ['$level', 'warn'] }),
                        suma: sumarDuracionSi(y(EXPR_EXTERNA, EXPR_CON_DURACION)),
                        n: contarSi(y(EXPR_EXTERNA, EXPR_CON_DURACION))
                    }
                }],
                rutas: [
                    { $match: { $expr: EXPR_EXTERNA } },
                    {
                        $group: {
                            _id: { $trim: { input: { $concat: [comoTexto('$method'), ' ', comoTexto('$path')] } } },
                            total: { $sum: 1 },
                            fallidas: contarSi(EXPR_FALLIDA),
                            suma: sumarDuracionSi(EXPR_CON_DURACION),
                            n: contarSi(EXPR_CON_DURACION)
                        }
                    }
                ],
                estados: [
                    { $match: { $expr: EXPR_EXTERNA } },
                    { $group: { _id: { $floor: { $divide: [STATUS, 100] } }, total: { $sum: 1 } } }
                ],
                duraciones: [
                    { $match: { $expr: y(EXPR_EXTERNA, EXPR_CON_DURACION) } },
                    { $sort: { durationMs: 1 } },
                    { $group: { _id: null, valores: { $push: '$durationMs' } } }
                ],
                negocio: [
                    { $match: { type: 'business', event: EVENTO_VALIDO } },
                    { $group: { _id: '$event', total: { $sum: 1 } } }
                ],
                seguridad: [
                    { $match: { type: 'security', event: EVENTO_VALIDO } },
                    { $group: { _id: '$event', total: { $sum: 1 } } }
                ]
            }
        }
    ];
}

const numero = (v) => Number(v || 0);

/** Resultado del $facet → agregados con la forma de domain/logSummary.agregarRegistros(). */
function leerAgregados(doc = {}) {
    const t = doc.totales?.[0] || {};
    const lista = (clave) => doc[clave] || [];
    return {
        registros: numero(t.registros),
        solicitudes: numero(t.solicitudes),
        fallidas: numero(t.fallidas),
        porNivel: Object.fromEntries(lista('niveles').map((x) => [x._id, numero(x.total)])),
        porServicio: lista('servicios').map((s) => ({
            servicio: s._id, registros: numero(s.registros), errores: numero(s.errores), advertencias: numero(s.advertencias)
        })),
        serie: lista('serie').map((c) => ({
            indice: numero(c._id), solicitudes: numero(c.solicitudes), fallidas: numero(c.fallidas),
            errores: numero(c.errores), advertencias: numero(c.advertencias), suma: numero(c.suma), n: numero(c.n)
        })),
        rutas: lista('rutas').map((r) => ({
            ruta: r._id, total: numero(r.total), fallidas: numero(r.fallidas), suma: numero(r.suma), n: numero(r.n)
        })),
        estados: Object.fromEntries(lista('estados').map((e) => [`${numero(e._id)}xx`, numero(e.total)])),
        duraciones: (doc.duraciones?.[0]?.valores || []).map(Number),
        negocio: lista('negocio').map((e) => ({ nombre: e._id, total: numero(e.total) })),
        seguridad: lista('seguridad').map((e) => ({ nombre: e._id, total: numero(e.total) }))
    };
}

/**
 * Rangos equivalentes a "archivos del día que se cruzan con [desde, hasta] y siguen en retención"
 * de LogDirectory.archivosDe(). Devuelve los días (inicio UTC) y el rango de timestamps que cubren.
 */
function rangoDeArchivos({ desdeMs, hastaMs }, ahora = Date.now()) {
    const minimo = Math.max(desdeMs, ahora - (RETENCION_DIAS + 1) * DIA_MS) - DIA_MS;
    const primerDia = Math.ceil(minimo / DIA_MS) * DIA_MS;
    const ultimoDia = Math.floor(hastaMs / DIA_MS) * DIA_MS;
    return {
        dia: { $gte: new Date(primerDia), $lte: new Date(ultimoDia) },
        timestamp: { $gte: new Date(primerDia), $lt: new Date(ultimoDia + DIA_MS) }
    };
}

function pipelineUltimoRegistro(servicios, rango) {
    return [
        { $match: { service: { $in: servicios }, timestamp: rango.timestamp } },
        { $group: { _id: '$service', ultimo: { $max: '$timestamp' } } }
    ];
}

function pipelineArchivos(servicios, rango) {
    return [
        { $match: { service: { $in: servicios }, dia: rango.dia } },
        { $group: { _id: '$service', archivos: { $sum: 1 } } }
    ];
}

module.exports = {
    escaparRegex, construirFiltro, opcionesPagina, pipelineResumen, leerAgregados,
    rangoDeArchivos, pipelineUltimoRegistro, pipelineArchivos, EXPR_EXTERNA
};
