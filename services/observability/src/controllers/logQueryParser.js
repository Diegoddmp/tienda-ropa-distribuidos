// Validación de los parámetros de consulta de /api/logs y /api/logs/resumen.
// Convierte la query HTTP en filtros normalizados; rango por defecto: últimas 24 horas.
const { AppError, requestIdValido } = require('@tienda/shared');
const { NIVELES, TIPOS, RETENCION_DIAS, DIA_MS } = require('../domain/logRecord');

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

/**
 * @param {Record<string, unknown>} query req.query
 * @param {string[]} servicios servicios configurados (LOG_SOURCES)
 * @returns {{ desdeMs, hastaMs, servicio?, nivel?, tipo?, evento?, requestId?, q?, pagina, limite }}
 */
function leerFiltros(query, servicios, ahora = Date.now()) {
    const hastaMs = fecha(query.hasta, 'hasta') ?? ahora;
    const desdeMs = fecha(query.desde, 'desde') ?? hastaMs - DIA_MS;
    if (desdeMs > hastaMs) throw new AppError(400, "La fecha 'desde' debe ser anterior a 'hasta'");
    if (hastaMs - desdeMs > (RETENCION_DIAS + 1) * DIA_MS) {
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

module.exports = { leerFiltros };
