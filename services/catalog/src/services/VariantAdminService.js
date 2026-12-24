// Administración de variantes de un producto existente.
const { AppError } = require('@tienda/shared');

class VariantAdminService {
    constructor({ productRepository, variantRepository, inventorySync, salesClient, transactions }) {
        this.products = productRepository;
        this.variants = variantRepository;
        this.inventorySync = inventorySync;
        this.sales = salesClient;
        this.transactions = transactions;
    }

    // → { lista, variante }. La variante queda fuera de venta hasta que Sales registre su stock.
    async crear({ productoId, datos, stock, usuarioId }) {
        const { variante, alta } = await this.transactions.run('create_variant', async (db) => {
            if (!(await this.products.bloquearVisible(productoId, db))) throw new AppError(404, 'Producto no encontrado');
            const fila = await this.variants.crear({ ...datos, productoId }, db);
            const variante = { ...fila, stock };
            const alta = await this.inventorySync.encolar(
                { productoId: variante.producto_id, variantes: [variante], usuarioId, habilitaProducto: false }, db
            );
            return { variante, alta };
        });
        const lista = await this.inventorySync.asegurarListo(alta);
        variante.inventario_pendiente = !lista;
        return { lista, variante };
    }

    async actualizar(productoId, id, datos) {
        const variante = await this.variants.actualizar(productoId, id, datos);
        if (!variante) throw new AppError(404, 'Variante no encontrada');
        await this.sales.notificarInventario();
        return variante;
    }

    async desactivar(productoId, id) {
        if (!(await this.variants.desactivar(productoId, id))) throw new AppError(404, 'Variante no encontrada');
        await this.sales.notificarInventario();
    }
}

module.exports = { VariantAdminService };
