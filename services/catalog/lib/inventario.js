// El stock pertenece a Sales (sales_db). Catalog lo consulta por HTTP interno.
const { llamarServicio } = require('./internal');
const { logger } = require('./logger');

function urlVentas() {
    return process.env.SALES_URL || 'http://127.0.0.1:3003';
}

// Devuelve Map variante_id → stock, o null si Sales no responde.
// El catálogo sigue funcionando sin Sales: las variantes muestran stock null (no disponible).
async function stockDeVariantes(ids) {
    if (!ids.length) return new Map();
    const mapa = new Map();
    try {
        // Lotes de 500 (límite de la ruta interna).
        for (let i = 0; i < ids.length; i += 500) {
            const lote = ids.slice(i, i + 500);
            const filas = await llamarServicio(urlVentas(), `/internal/inventario?variantes=${lote.join(',')}`, { timeoutMs: 2000 });
            for (const fila of filas) mapa.set(Number(fila.variante_id), fila.stock);
        }
        return mapa;
    } catch {
        logger.warn('No se pudo consultar el stock en Sales', {
            type: 'application', event: 'stock_lookup_failed', dependency: 'sales'
        });
        return null;
    }
}

// Registra el stock inicial de variantes nuevas en Sales. Lanza AppError si falla.
async function registrarStockInicial(variantes, usuarioId) {
    return llamarServicio(urlVentas(), '/internal/inventario', {
        method: 'POST',
        body: { usuario_id: usuarioId, variantes },
        timeoutMs: 4000
    });
}

async function avisarInventarioDisponible() {
    try {
        await llamarServicio(urlVentas(), '/internal/inventario/notificar', { method: 'POST', timeoutMs: 700 });
    } catch {
        // El inventario ya está publicado. El cliente también puede recargar el catálogo.
    }
}

module.exports = { stockDeVariantes, registrarStockInicial, avisarInventarioDisponible };
