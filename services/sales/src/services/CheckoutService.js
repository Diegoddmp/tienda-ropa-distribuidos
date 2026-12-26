// Checkout con pago (simulado) e idempotencia.
// Si el pago se aprueba: pedido + detalle + pago + descuento de stock en UNA transacción.
// Si se rechaza: solo queda el intento rechazado, sin pedido ni descuento de stock.
// El resultado es un objeto con `tipo` que el controlador traduce a HTTP:
//   'aprobado' (201) | 'rechazado' (402) | 'repetido' (200, mismo resultado que el original)
const { randomBytes } = require('node:crypto');
const { AppError } = require('@tienda/shared');
const { validarCompra, calcularTotal, asegurarStock } = require('../domain/purchase');
const { validarEntrega } = require('../domain/delivery/envio');
const { centavosATexto } = require('../domain/money');
const { avisoDeCompra, avisoDeStock } = require('../domain/avisos');

function nuevaReferencia() {
    return `SIM-${Date.now().toString(36).toUpperCase()}-${randomBytes(4).toString('hex').toUpperCase()}`;
}

class CheckoutService {
    constructor({ paymentGateway, catalogClient, orderRepository, inventoryRepository, paymentRepository, noticeRepository, deliveryRepository, tienda, transactions, notifier, logger }) {
        this.gateway = paymentGateway;
        this.catalog = catalogClient;
        this.orders = orderRepository;
        this.inventory = inventoryRepository;
        this.payments = paymentRepository;
        this.notices = noticeRepository;
        this.deliveries = deliveryRepository;
        this.tienda = tienda;
        this.transactions = transactions;
        this.notifier = notifier;
        this.logger = logger;
    }

    async pagar({ usuario, clave, body }) {
        const { nombre, items, ids } = validarCompra(body, usuario);
        const entrega = validarEntrega(body.entrega, this.tienda);
        const autorizacion = this.gateway.autorizar(body?.tarjeta);

        // Doble clic / reintento: si la clave ya se usó, se devuelve el mismo resultado sin cobrar de nuevo.
        const previo = await this.payments.buscarPorClave(usuario.id, clave);
        if (previo) return this.#repetido(previo);

        // El total se calcula con los precios vigentes de Catalog, nunca con importes del navegador.
        const catalogo = await this.catalog.obtenerVariantes(ids);
        const totalCentavos = calcularTotal(items, catalogo);
        const monto = centavosATexto(totalCentavos);
        const compra = { usuario, clave, nombre, items, ids, catalogo, totalCentavos, monto, autorizacion, entrega };

        return autorizacion.aprobado ? this.#aprobar(compra) : this.#rechazar(compra);
    }

    // ---------- Pago rechazado: solo se registra el intento ----------
    async #rechazar({ usuario, clave, monto, autorizacion }) {
        const pago = await this.payments.registrarRechazo({
            referencia: nuevaReferencia(), usuarioId: usuario.id, clave, monto,
            marca: autorizacion.marca, ultimos4: autorizacion.ultimos4, motivo: autorizacion.motivo
        });
        if (!pago) return this.#repetido(await this.payments.buscarPorClave(usuario.id, clave));

        this.logger.warn('Pago simulado rechazado', {
            type: 'business', event: 'payment_rejected', paymentMethod: autorizacion.metodo,
            cardBrand: autorizacion.marca, status: 402
        });
        return { tipo: 'rechazado', pago };
    }

    // ---------- Pago aprobado: pedido + pago + stock en una sola transacción ----------
    async #aprobar({ usuario, clave, nombre, items, ids, catalogo, totalCentavos, monto, autorizacion, entrega }) {
        let resultado;
        try {
            resultado = await this.transactions.run('checkout_payment', async (db, tx) => {
                // Reservar la clave primero. Si ya se confirmó otra petición con la misma clave,
                // no se inserta nada: se cierra la transacción y se repite el resultado original.
                const pagoId = await this.payments.reservar({
                    referencia: nuevaReferencia(), usuarioId: usuario.id, clave, monto,
                    marca: autorizacion.marca, ultimos4: autorizacion.ultimos4
                }, db);
                if (pagoId === null) {
                    tx.markRollbackOnly();
                    return { yaProcesado: true };
                }

                const stock = await this.inventory.bloquearStock(ids, db);
                asegurarStock(items, stock, catalogo);
                const { pedido, detalles } = await this.#registrarPedido(db, { usuario, nombre, items, catalogo, stock, totalCentavos, entrega });
                const pago = await this.payments.aprobar(pagoId, { pedidoId: pedido.id, motivo: autorizacion.motivo }, db);
                const avisos = await this.#registrarAvisos(db, { pedido, items, catalogo, stock, tipoEnvio: entrega.tipoEnvio });
                return { pedido, detalles, pago, avisos };
            });
        } catch (error) {
            if (error instanceof AppError && error.status === 409) {
                // Sin stock: la transacción se revirtió completa, no hubo cobro.
                error.detail = `${error.detail} No se realizó ningún cobro.`;
            }
            throw error;
        }

        if (resultado.yaProcesado) return this.#repetido(await this.payments.buscarPorClave(usuario.id, clave));

        const { pedido, detalles, pago, avisos } = resultado;
        this.logger.info('Pago simulado aprobado y pedido registrado', {
            type: 'business', event: 'payment_approved', paymentMethod: autorizacion.metodo,
            cardBrand: autorizacion.marca, itemCount: detalles.length, status: 201
        });

        const pedidoConPago = {
            ...pedido,
            estado_pago: 'aprobado',
            referencia_pago: pago.referencia,
            metodo_pago: pago.metodo,
            marca_pago: pago.marca,
            ultimos4_pago: pago.ultimos4
        };

        // Eventos después del COMMIT: el pedido solo para administradores y el dueño.
        this.notifier.pedidoCreado(pedido, { pedido: pedidoConPago, detalles });
        this.notifier.inventarioActualizado();
        this.notifier.avisosCreados(avisos);
        return { tipo: 'aprobado', pago, pedido: pedidoConPago, detalles };
    }

    // Inserta pedido, detalle, descuento de stock y movimientos dentro de la transacción.
    async #registrarPedido(db, { usuario, nombre, items, catalogo, stock, totalCentavos, entrega }) {
        const { telefono, ...envio } = entrega;
        const pedido = await this.orders.crear({
            nombre, total: centavosATexto(totalCentavos), usuarioId: usuario.id, telefono, direccion: envio.direccion
        }, db);
        await this.deliveries.crear({ pedidoId: pedido.id, origen: this.tienda, ...envio, elegido: true }, db);
        const detalles = [];

        for (const item of items) {
            const variante = catalogo.get(item.variante_id);
            const stockAnterior = stock.get(item.variante_id);
            const stockNuevo = stockAnterior - item.cantidad;

            await this.inventory.actualizarStock(item.variante_id, stockNuevo, db);
            detalles.push(await this.orders.agregarDetalle({
                pedidoId: pedido.id, varianteId: item.variante_id, cantidad: item.cantidad,
                precio: variante.precio, nombre: variante.nombre, talla: variante.talla, color: variante.color
            }, db));
            await this.inventory.registrarSalidaPorVenta({
                varianteId: item.variante_id, pedidoId: pedido.id, cantidad: item.cantidad,
                stockAnterior, stockNuevo, usuarioId: usuario.id
            }, db);
        }
        return { pedido, detalles };
    }

    // `stock` conserva las cantidades previas a la compra.
    async #registrarAvisos(db, { pedido, items, catalogo, stock, tipoEnvio }) {
        const unidades = items.reduce((total, item) => total + item.cantidad, 0);
        const nuevos = [avisoDeCompra(pedido, unidades, tipoEnvio)];
        for (const { variante_id: id, cantidad } of items) {
            const aviso = avisoDeStock(catalogo.get(id), stock.get(id), stock.get(id) - cantidad);
            if (aviso) nuevos.push({ ...aviso, pedidoId: pedido.id });
        }
        return this.notices.crearVarios(nuevos, db);
    }

    // Repite la respuesta de un intento ya procesado con la misma clave (idempotencia).
    async #repetido(pago) {
        this.logger.info('Intento de pago repetido: se devuelve el resultado original', {
            type: 'business', event: 'payment_replayed', paymentStatus: pago.estado
        });
        if (pago.estado === 'rechazado') return { tipo: 'rechazado', pago };
        if (pago.estado === 'pendiente') {
            throw new AppError(409, 'El pago se está procesando', { action: 'Espere unos segundos y consulte sus pedidos.' });
        }
        const [pedido, detalles] = await Promise.all([
            this.orders.buscar(pago.pedido_id),
            this.orders.detalles(pago.pedido_id)
        ]);
        return { tipo: 'repetido', pago, pedido: pedido && { ...pedido, estado_pago: pago.estado }, detalles };
    }
}

module.exports = { CheckoutService };
