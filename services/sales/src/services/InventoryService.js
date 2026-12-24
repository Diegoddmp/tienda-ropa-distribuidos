// Casos de uso del inventario. No conoce Express ni SQL: usa repositorios, el cliente
// de Catalog, el gestor de transacciones y el notificador (todos inyectados).
const { AppError } = require('@tienda/shared');

class InventoryService {
    constructor({ inventoryRepository, catalogClient, transactions, notifier, logger }) {
        this.inventory = inventoryRepository;
        this.catalog = catalogClient;
        this.transactions = transactions;
        this.notifier = notifier;
        this.logger = logger;
    }

    async listar() {
        const filas = await this.#conDatosDeCatalogo(await this.inventory.listar());
        return filas.sort((a, b) =>
            a.producto.localeCompare(b.producto) || a.talla.localeCompare(b.talla) || a.color.localeCompare(b.color));
    }

    async listarPorProducto(productoId) {
        return this.#conDatosDeCatalogo(await this.inventory.listarPorProducto(productoId));
    }

    // Ajuste manual de un administrador, con movimiento de trazabilidad.
    async ajustarStock({ varianteId, stock, motivo, usuarioId }) {
        const { variante, cambio } = await this.transactions.run('adjust_inventory', async (db) => {
            const actual = await this.inventory.bloquearVariante(varianteId, db);
            if (!actual) throw new AppError(404, 'Variante no encontrada');

            const diferencia = stock - actual.stock;
            const actualizada = await this.inventory.ajustarStock(varianteId, stock, db);
            if (diferencia !== 0) {
                await this.inventory.registrarAjuste({
                    varianteId, diferencia, stockAnterior: actual.stock, stockNuevo: stock,
                    motivo: motivo || 'Actualización manual de inventario', usuarioId
                }, db);
            }
            return { variante: actualizada, cambio: { id: actual.variante_id, changed: diferencia !== 0 } };
        });

        this.logger.info('Ajuste de inventario confirmado', {
            type: 'business', event: 'inventory_adjusted', variantId: cambio.id, changed: cambio.changed, status: 200
        });
        this.notifier.inventarioActualizado();
        return variante;
    }

    // Uso interno (Catalog): stock de varias variantes.
    stockDeVariantes(ids) {
        return this.inventory.stockDeVariantes(ids);
    }

    // Uso interno (Catalog): stock inicial de variantes nuevas. Idempotente.
    async registrarStockInicial({ variantes, usuarioId }) {
        const creadas = await this.transactions.run('initial_inventory', async (db) => {
            let total = 0;
            for (const v of [...variantes].sort((a, b) => a.variante_id - b.variante_id)) {
                const creada = await this.inventory.crearSiNoExiste(v, db);
                if (!creada) {
                    const productoId = await this.inventory.productoDeVariante(v.variante_id, db);
                    if (productoId !== v.producto_id) throw new AppError(409, 'La variante ya pertenece a otro producto');
                }
                if (creada && v.stock > 0) {
                    await this.inventory.registrarIngresoInicial({ varianteId: v.variante_id, stock: v.stock, usuarioId }, db);
                }
                if (creada) total++;
            }
            return total;
        });
        this.logger.info('Stock inicial registrado', {
            type: 'business', event: 'inventory_initialized', variantCount: creadas, status: 201
        });
        return creadas;
    }

    notificarCambio() {
        this.notifier.inventarioActualizado();
    }

    // Une el stock (sales_db) con nombre, talla y color de Catalog. Solo productos activos.
    async #conDatosDeCatalogo(filas) {
        const catalogo = await this.catalog.obtenerVariantes(filas.map((f) => f.variante_id));
        return filas
            .map((fila) => {
                const variante = catalogo.get(fila.variante_id);
                if (!variante || variante.activo === false) return null;
                return {
                    variante_id: fila.variante_id,
                    producto: variante.nombre,
                    talla: variante.talla,
                    color: variante.color,
                    stock: fila.stock
                };
            })
            .filter(Boolean);
    }
}

module.exports = { InventoryService };
