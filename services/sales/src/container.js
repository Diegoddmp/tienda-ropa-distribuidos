// Composition Root de Sales: el ÚNICO lugar donde se crean las dependencias y se conectan.
// Cada clase recibe lo que necesita por constructor (inyección de dependencias), así que
// para probar basta con pasar sustitutos en `overrides` (por ejemplo, un pool en memoria).
const { TransactionManager, createPool, createAuthMiddleware, SessionChecker } = require('@tienda/shared');
const { config } = require('./config/env');
const { logger } = require('./config/logger');

const { InventoryRepository } = require('./repositories/InventoryRepository');
const { OrderRepository } = require('./repositories/OrderRepository');
const { PaymentRepository } = require('./repositories/PaymentRepository');
const { NoticeRepository } = require('./repositories/NoticeRepository');
const { DeliveryRepository } = require('./repositories/DeliveryRepository');
const { DispatchRepository } = require('./repositories/DispatchRepository');
const { ChatRepository } = require('./repositories/ChatRepository');
const { CatalogClient } = require('./infrastructure/clients/CatalogClient');
const { NullNotifier } = require('./infrastructure/events/EventBusNotifier');
const { SimulatedCardGateway } = require('./domain/payment/SimulatedCardGateway');
const { InventoryService } = require('./services/InventoryService');
const { OrderService } = require('./services/OrderService');
const { CheckoutService } = require('./services/CheckoutService');
const { PaymentService } = require('./services/PaymentService');
const { NoticeService } = require('./services/NoticeService');
const { OrderAutomationService } = require('./services/OrderAutomationService');
const { DeliveryService } = require('./services/DeliveryService');
const { DispatchService } = require('./services/DispatchService');
const { ChatService } = require('./services/ChatService');
const { InventoryController } = require('./controllers/InventoryController');
const { OrderController } = require('./controllers/OrderController');
const { PaymentController } = require('./controllers/PaymentController');
const { NoticeController } = require('./controllers/NoticeController');
const { DeliveryController } = require('./controllers/DeliveryController');
const { DispatchController } = require('./controllers/DispatchController');
const { ChatController } = require('./controllers/ChatController');

/**
 * @param {{ pool?, catalogClient?, paymentGateway?, notifier?, sessionChecker? }} [overrides]
 */
function buildContainer(overrides = {}) {
    // ---- infraestructura ----
    const pool = overrides.pool || createPool({ logger });
    const transactions = new TransactionManager({ pool, logger });
    const catalogClient = overrides.catalogClient || new CatalogClient({ baseUrl: config.catalogUrl });
    const paymentGateway = overrides.paymentGateway || new SimulatedCardGateway();
    const sessionChecker = overrides.sessionChecker || new SessionChecker();
    const auth = createAuthMiddleware({ sessionChecker });
    // El notificador real publica en el bus de eventos (lo arma app.js); sin él, NullNotifier.
    const notifier = overrides.notifier || new NullNotifier();

    // ---- repositorios ----
    const inventoryRepository = new InventoryRepository({ pool });
    const orderRepository = new OrderRepository({ pool });
    const paymentRepository = new PaymentRepository({ pool });
    const noticeRepository = new NoticeRepository({ pool });
    const deliveryRepository = new DeliveryRepository({ pool });

    // ---- servicios de negocio ----
    const comun = { transactions, notifier, logger };
    const inventoryService = new InventoryService({ inventoryRepository, catalogClient, ...comun });
    const { tienda, entregaConfirmarSegundos: confirmarSegundos } = config;
    const dispatchService = new DispatchService({
        dispatchRepository: new DispatchRepository({ pool }), orderRepository, deliveryRepository, noticeRepository, tienda, ...comun
    });
    const orderService = new OrderService({
        orderRepository, inventoryRepository, paymentRepository, noticeRepository, deliveryRepository, dispatchService, confirmarSegundos, ...comun
    });
    const checkoutService = new CheckoutService({
        paymentGateway, catalogClient, orderRepository, inventoryRepository, paymentRepository, noticeRepository, deliveryRepository, tienda, ...comun
    });
    const paymentService = new PaymentService({ paymentRepository, paymentGateway });
    const deliveryService = new DeliveryService({ orderRepository, deliveryRepository, noticeRepository, dispatchService, tienda, ...comun });
    const { activo, prepararSegundos } = config.pedidosAutomaticos;
    const orderAutomationService = new OrderAutomationService({
        orderRepository, noticeRepository, ...comun,
        pasos: activo ? [{ desde: 'pendiente', hacia: 'preparando', segundos: prepararSegundos }] : [],
        tareas: [
            () => deliveryService.avisarLlegadas(),
            () => orderService.confirmarVencidas(),
            () => dispatchService.finalizarRegresos()
        ]
    });

    // ---- controladores HTTP ----
    return {
        config,
        logger,
        pool,
        auth,
        sessionChecker,
        orderAutomationService,
        noticeController: new NoticeController({ noticeService: new NoticeService({ noticeRepository }) }),
        dispatchController: new DispatchController({ dispatchService }),
        deliveryController: new DeliveryController({ deliveryService }),
        chatController: new ChatController({ chatService: new ChatService({ chatRepository: new ChatRepository({ pool }), noticeRepository, ...comun }) }),
        inventoryController: new InventoryController({ inventoryService }),
        orderController: new OrderController({ orderService }),
        paymentController: new PaymentController({ checkoutService, paymentService })
    };
}

module.exports = { buildContainer };
