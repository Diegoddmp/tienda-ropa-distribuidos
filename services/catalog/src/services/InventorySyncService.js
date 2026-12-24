// Alta de inventario en Sales para variantes nuevas (patrón Outbox + compensación).
// 1. En la MISMA transacción que crea las variantes se encola el trabajo (altas_inventario).
// 2. Tras el COMMIT se intenta registrar el stock en Sales; si responde, las variantes
//    (y el producto) dejan de estar "pendientes" y se pueden vender.
// 3. Si Sales no responde, se quedan fuera de venta y un temporizador reintenta.
const { AppError } = require('@tienda/shared');

class InventorySyncService {
    constructor({ inventoryJobRepository, productRepository, variantRepository, salesClient, transactions, logger }) {
        this.jobs = inventoryJobRepository;
        this.products = productRepository;
        this.variants = variantRepository;
        this.sales = salesClient;
        this.transactions = transactions;
        this.logger = logger;
    }

    // Se llama DENTRO de la transacción que crea las variantes (`db`).
    encolar({ productoId, variantes, usuarioId, habilitaProducto }, db) {
        const filas = variantes.map(({ id, stock }) => ({ variante_id: id, producto_id: productoId, stock }));
        return this.jobs.encolar({ productoId, variantes: filas, usuarioId, habilitaProducto }, db);
    }

    // Intenta completar ya la alta indicada. true = inventario listo; false = queda pendiente.
    async asegurarListo(id) {
        try {
            return await this.procesar(id);
        } catch (error) {
            if (!(error instanceof AppError)) {
                this.logger.warn('Alta pendiente de recuperación', { type: 'application', event: 'inventory_sync_pending' });
            }
            return false;
        }
    }

    // Procesa un trabajo vencido (o el indicado). El trabajo y las variantes cambian juntos:
    // hasta recibir la confirmación de Sales, la compensación es mantenerlos fuera de venta.
    async procesar(id = null) {
        let trabajo = null;
        try {
            const sinTrabajo = await this.transactions.run('sync_initial_inventory', async (db) => {
                trabajo = await this.jobs.tomarSiguiente(id, db);
                // Con id: si el trabajo ya no existe, otra recuperación lo completó.
                if (!trabajo) return { terminado: id != null && !(await this.jobs.existe(id, db)) };

                await this.sales.registrarStockInicial(trabajo.variantes, Number(trabajo.usuario_id));
                await this.variants.habilitarInventario(trabajo.variantes.map((v) => v.variante_id), db);
                if (trabajo.habilita_producto) await this.products.habilitarInventario(trabajo.producto_id, db);
                await this.jobs.eliminar(trabajo.id, db);
                return null;
            });
            if (sinTrabajo) return sinTrabajo.terminado;
        } catch (error) {
            if (!trabajo) throw error;
            this.logger.warn('Alta de inventario pendiente', { type: 'application', event: 'inventory_sync_pending', status: error.status });
        }

        // Una recuperación concurrente puede haber completado el trabajo.
        if (await this.jobs.posponer(trabajo.id)) return false;
        // Confirmado: el producto ya es visible; se limpia la caché después del COMMIT.
        await this.products.invalidar(trabajo.producto_id);
        await this.sales.notificarInventario();
        return true;
    }

    // Reintento periódico de las altas pendientes. Devuelve el temporizador (para detenerlo).
    iniciarSincronizacion(intervaloMs = 1000) {
        let enCurso = false;
        const timer = setInterval(async () => {
            if (enCurso) return;
            enCurso = true;
            try {
                await this.procesar();
            } catch {
                this.logger.warn('No se pudo consultar la cola de inventario', { type: 'application', event: 'inventory_queue_unavailable' });
            } finally {
                enCurso = false;
            }
        }, intervaloMs);
        timer.unref();
        return timer;
    }
}

module.exports = { InventorySyncService };
