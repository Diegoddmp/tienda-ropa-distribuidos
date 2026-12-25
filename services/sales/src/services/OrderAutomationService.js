// Lo que pasa solo con el tiempo: los pedidos PAGADOS pasan a preparación y se atienden las tareas
// del reparto (llegadas, entregas sin confirmar y regresos). El administrador decide cuándo sale cada uno.
// Cada paso vuelve a comprobar el estado con el pedido bloqueado, así que nunca se pisan
// (tampoco si hay varias réplicas de Sales).
const { OrderStatus } = require('../domain/OrderStatus');
const { avisosDeEstado } = require('../domain/avisos');

class OrderAutomationService {
    /** @param {{ pasos: { desde: string, hacia: string, segundos: number }[], tareas: (() => Promise<void>)[] }} deps */
    constructor({ orderRepository, noticeRepository, transactions, notifier, logger, pasos, tareas }) {
        this.orders = orderRepository;
        this.notices = noticeRepository;
        this.transactions = transactions;
        this.notifier = notifier;
        this.logger = logger;
        this.pasos = pasos;
        this.tareas = tareas;
    }

    async procesar() {
        for (const paso of this.pasos) {
            const ids = await this.orders.listosParaAvanzar({ estado: paso.desde, segundos: paso.segundos });
            for (const id of ids) await this.#avanzar(id, paso);
        }
        for (const tarea of this.tareas) await tarea();
    }

    async #avanzar(id, { desde, hacia }) {
        const resultado = await this.transactions.run('auto_advance_order', async (db) => {
            const actual = await this.orders.bloquear(id, db);
            if (actual?.estado !== desde) return null; // Alguien lo cambió o canceló antes.
            OrderStatus.asegurarTransicion(desde, hacia);
            const actualizado = await this.orders.cambiarEstado(id, hacia, db);
            await this.orders.registrarHistorial({
                pedidoId: id, estadoAnterior: desde, estadoNuevo: hacia, usuarioId: null, observacion: 'Avance automático'
            }, db);
            const avisos = await this.notices.crearVarios(avisosDeEstado(actualizado), db);
            return { pedido: { ...actualizado, ...await this.orders.estadoDePago(id, db) }, avisos };
        });
        if (!resultado) return;
        this.logger.info('Pedido avanzado automáticamente', {
            type: 'business', event: 'order_auto_advanced', orderStatus: hacia, status: 200
        });
        this.notifier.estadoPedidoActualizado(resultado.pedido);
        this.notifier.avisosCreados(resultado.avisos);
    }

    iniciar(intervaloMs) {
        let enCurso = false;
        const timer = setInterval(async () => {
            if (enCurso) return;
            enCurso = true;
            try {
                await this.procesar();
            } catch {
                this.logger.warn('No se pudieron avanzar los pedidos', { type: 'application', event: 'order_automation_failed' });
            } finally {
                enCurso = false;
            }
        }, intervaloMs);
        timer.unref();
        return timer;
    }
}

module.exports = { OrderAutomationService };
