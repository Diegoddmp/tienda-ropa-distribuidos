// Modelo de un registro de log (dominio puro: sin archivos, sin MongoDB, sin Express).
// Un registro interno es { ms, timestamp, level, service, ... } con SOLO los campos permitidos.
// Lo usan el lector de archivos, el ingestor hacia MongoDB y los filtros.

const NIVELES = ['error', 'warn', 'info', 'http', 'debug'];
const TIPOS = ['http', 'error', 'business', 'security', 'transaction', 'application'];
const RETENCION_DIAS = 14;
const DIA_MS = 86_400_000;

// Campos que se exponen. Los logs ya excluyen credenciales, tokens y cuerpos.
const CAMPOS = [
    'timestamp', 'level', 'service', 'type', 'event', 'message', 'method', 'path', 'status',
    'durationMs', 'requestId', 'upstream', 'operation', 'dependency', 'migration',
    'paymentStatus', 'paymentMethod', 'cardBrand', 'orderStatus', 'itemCount', 'variantId',
    'productId', 'variantCount', 'changed', 'attempt', 'authenticated', 'code', 'port', 'total'
];

// Campos sobre los que busca el filtro de texto libre `q`.
const CAMPOS_BUSQUEDA = ['message', 'event', 'path', 'requestId', 'operation'];

// Rutas del Gateway que no cuentan como "solicitudes" de usuarios.
const RUTAS_EXCLUIDAS = ['/health', '/health/ready', '/socket.io/', '/api/auth/health'];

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

// Convierte una línea JSON de Winston en registro; null si está incompleta, dañada o no es válida.
function parsearLinea(linea, servicio) {
    if (!linea || linea[0] !== '{') return null;
    try {
        return limpiar(JSON.parse(linea), servicio);
    } catch {
        return null; // línea incompleta (escritura en curso) o dañada
    }
}

// Texto (en minúsculas) sobre el que se aplica el filtro `q`.
function textoBusqueda(r) {
    return CAMPOS_BUSQUEDA.map((c) => r[c]).filter(Boolean).join(' ').toLowerCase();
}

// ¿Es una solicitud externa atendida por el Gateway? (base de "solicitudes", latencia y rutas)
function esSolicitudExterna(r) {
    if (r.service !== 'api-gateway' || r.event !== 'request_completed') return false;
    return !RUTAS_EXCLUIDAS.includes(r.path || '');
}

// ¿Cumple el registro los filtros (salvo rango y servicio, que aplica el almacén)?
function coincide(r, f) {
    if (f.nivel && r.level !== f.nivel) return false;
    if (f.tipo && r.type !== f.tipo) return false;
    if (f.evento && r.event !== f.evento) return false;
    if (f.requestId && r.requestId !== f.requestId) return false;
    if (f.q && !textoBusqueda(r).includes(f.q)) return false;
    return true;
}

// Vista pública del registro (sin el campo interno `ms`).
function publico(r) {
    const { ms: _ms, ...resto } = r;
    return resto;
}

module.exports = {
    NIVELES, TIPOS, RETENCION_DIAS, DIA_MS, CAMPOS, CAMPOS_BUSQUEDA, RUTAS_EXCLUIDAS,
    limpiar, parsearLinea, textoBusqueda, esSolicitudExterna, coincide, publico
};
