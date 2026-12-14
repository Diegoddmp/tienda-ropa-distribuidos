// Datos de productos que pertenecen a Catalog (catalog_db), obtenidos por HTTP interno.
// Sales guarda el stock; Catalog, el nombre, la talla, el color, el precio y si el producto está activo.
const { llamarServicio } = require('./internal');

function urlCatalogo() {
    return process.env.CATALOG_URL || 'http://127.0.0.1:3002';
}

// Devuelve un Map variante_id → { id, producto_id, nombre, precio, talla, color, activo }.
async function obtenerVariantes(ids) {
    const unicos = [...new Set(ids.map(Number))].filter((id) => Number.isInteger(id) && id > 0);
    if (!unicos.length) return new Map();
    const datos = await llamarServicio(urlCatalogo(), `/internal/variantes?ids=${unicos.join(',')}`);
    return new Map((Array.isArray(datos) ? datos : []).map((v) => [Number(v.id), v]));
}

module.exports = { obtenerVariantes, urlCatalogo };
