// Claves de la caché del catálogo. Todas con prefijo `catalog:` para compartir Redis sin choques.
// Solo se cachean datos propios de Catalog; el stock (Sales) siempre se consulta en vivo.
const PREFIJO = 'catalog:';

const cacheKeys = Object.freeze({
    productosPublicos: PREFIJO + 'productos:publicos',
    productoPublico: (id) => PREFIJO + 'productos:detalle:' + Number(id),
    categorias: PREFIJO + 'categorias:lista'
});

module.exports = { cacheKeys };
