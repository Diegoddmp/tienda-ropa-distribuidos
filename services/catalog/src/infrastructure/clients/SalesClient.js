// Adaptador hacia el microservicio Sales (dueño del stock, en sales_db).
// Los servicios de negocio dependen de este cliente, no de fetch ni de URLs.
const { InternalHttpClient } = require('@tienda/shared');

const LOTE = 500; // límite de ids por consulta en GET /internal/inventario

class SalesClient {
    /** @param {{ baseUrl?: string, http?: InternalHttpClient, logger }} deps */
    constructor({ baseUrl, http = new InternalHttpClient({ baseUrl }), logger }) {
        this.http = http;
        this.logger = logger;
    }

    // Devuelve Map variante_id → stock, o null si Sales no responde.
    // El catálogo sigue funcionando sin Sales: las variantes muestran stock null (no disponible).
    async stockDeVariantes(ids) {
        if (!ids.length) return new Map();
        const mapa = new Map();
        try {
            for (let i = 0; i < ids.length; i += LOTE) {
                const lote = ids.slice(i, i + LOTE);
                const filas = await this.http.get(`/internal/inventario?variantes=${lote.join(',')}`, { timeoutMs: 2000 });
                for (const fila of filas) mapa.set(Number(fila.variante_id), fila.stock);
            }
            return mapa;
        } catch {
            this.logger.warn('No se pudo consultar el stock en Sales', {
                type: 'application', event: 'stock_lookup_failed', dependency: 'sales'
            });
            return null;
        }
    }

    // Registra el stock inicial de variantes nuevas en Sales. Lanza AppError si falla.
    registrarStockInicial(variantes, usuarioId) {
        return this.http.post('/internal/inventario', { usuario_id: usuarioId, variantes }, { timeoutMs: 4000 });
    }

    // Pide a Sales que avise a los navegadores (Socket.IO) que cambió el inventario.
    async notificarInventario() {
        try {
            await this.http.post('/internal/inventario/notificar', undefined, { timeoutMs: 700 });
        } catch {
            // El inventario ya está publicado. El cliente también puede recargar el catálogo.
        }
    }
}

module.exports = { SalesClient };
