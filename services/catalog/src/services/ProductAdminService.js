// Administración de productos: alta atómica con variantes, actualización y baja lógica.
const { AppError } = require('@tienda/shared');

class ProductAdminService {
    constructor({ productRepository, variantRepository, inventorySync, transactions, logger }) {
        this.products = productRepository;
        this.variants = variantRepository;
        this.inventorySync = inventorySync;
        this.transactions = transactions;
        this.logger = logger;
    }

    // Producto + variantes + trabajo de inventario en UNA transacción; luego se intenta
    // registrar el stock en Sales. → { listo, producto, variantes }
    async crear({ datos, variantes, usuarioId }) {
        const { producto, variantesCreadas, alta } = await this.transactions.run('create_product', async (db) => {
            const producto = await this.products.crear(datos, db);
            const variantesCreadas = [];
            for (const v of variantes) {
                const fila = await this.variants.crearInicial({ productoId: producto.id, talla: v.talla, color: v.color }, db);
                variantesCreadas.push({ ...fila, stock: v.stock });
            }
            const alta = await this.inventorySync.encolar(
                { productoId: producto.id, variantes: variantesCreadas, usuarioId, habilitaProducto: true }, db
            );
            return { producto, variantesCreadas, alta };
        });

        const listo = await this.inventorySync.asegurarListo(alta);
        producto.inventario_pendiente = !listo;
        for (const variante of variantesCreadas) variante.inventario_pendiente = !listo;
        this.logger.info('Producto registrado', {
            type: 'business', event: 'product_created', productId: producto.id,
            variantCount: variantesCreadas.length, status: listo ? 201 : 202
        });
        return { listo, producto, variantes: variantesCreadas };
    }

    async actualizar(id, datos) {
        const producto = await this.products.actualizar(id, datos);
        if (!producto) throw new AppError(404, 'Producto no encontrado');
        this.logger.info('Producto actualizado', {
            type: 'business', event: 'product_updated', productId: producto.id, status: 200
        });
        return producto;
    }

    async desactivar(id) {
        const producto = await this.products.desactivar(id);
        if (!producto) throw new AppError(404, 'Producto no encontrado');
        this.logger.info('Producto desactivado', {
            type: 'business', event: 'product_disabled', productId: producto.id, status: 200
        });
        return producto;
    }
}

module.exports = { ProductAdminService };
