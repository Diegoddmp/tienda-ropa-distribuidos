// Adaptador hacia el microservicio Catalog (dueño de nombres, tallas, colores y precios).
// Los servicios de negocio dependen de este cliente, no de fetch ni de URLs.
const { InternalHttpClient } = require('@tienda/shared');

class CatalogClient {
    /** @param {{ baseUrl?: string, http?: InternalHttpClient }} deps */
    constructor({ baseUrl, http = new InternalHttpClient({ baseUrl }) }) {
        this.http = http;
    }

    // Devuelve Map variante_id → { id, producto_id, nombre, precio, talla, color, activo }.
    async obtenerVariantes(ids) {
        const unicos = [...new Set(ids.map(Number))].filter((id) => Number.isInteger(id) && id > 0);
        if (!unicos.length) return new Map();
        const datos = await this.http.get(`/internal/variantes?ids=${unicos.join(',')}`);
        return new Map((Array.isArray(datos) ? datos : []).map((v) => [Number(v.id), v]));
    }
}

module.exports = { CatalogClient };
