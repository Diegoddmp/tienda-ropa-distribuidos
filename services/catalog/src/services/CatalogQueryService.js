// Consultas del catálogo (lado de lectura). Une los datos de Catalog (posiblemente desde la
// caché) con el stock EN VIVO de Sales. No conoce Express ni SQL.
const { AppError } = require('@tienda/shared');

class CatalogQueryService {
    constructor({ productRepository, variantRepository, salesClient }) {
        this.products = productRepository;
        this.variants = variantRepository;
        this.sales = salesClient;
    }

    // → { productos, stockDisponible }. Si Sales no responde, stock null en cada variante.
    async listarProductos() {
        const productos = await this.products.listarPublicos();
        const ids = productos.flatMap((p) => p.variantes.map((v) => v.id));
        const stock = await this.sales.stockDeVariantes(ids);
        for (const producto of productos) {
            for (const variante of producto.variantes) {
                variante.stock = stock ? (stock.get(variante.id) ?? 0) : null;
            }
        }
        return { productos, stockDisponible: Boolean(stock) };
    }

    async obtenerProducto(id) {
        const producto = await this.products.obtenerPublico(id);
        if (!producto) throw new AppError(404, 'Producto no encontrado');
        return producto;
    }

    listarAdministracion() {
        return this.products.listarAdministracion();
    }

    // Variantes visibles de un producto (o una sola con `id`) con su stock.
    async listarVariantes(productoId, id = null) {
        if (!(await this.products.existeVisible(productoId))) throw new AppError(404, 'Producto no encontrado');
        const variantes = await this.variants.listarVisibles(productoId, id);
        if (id != null && !variantes.length) throw new AppError(404, 'Variante no encontrada');
        const stock = await this.sales.stockDeVariantes(variantes.map((v) => v.id));
        return {
            variantes: variantes.map((v) => ({ ...v, stock: stock ? stock.get(v.id) ?? 0 : null })),
            stockDisponible: Boolean(stock)
        };
    }

    // Uso interno (Sales): nombre, precio vigente y si cada variante se puede vender.
    datosInternosDeVariantes(ids) {
        return this.variants.datosInternos(ids);
    }
}

module.exports = { CatalogQueryService };
