// Composition Root de Sales: el ÚNICO lugar donde se crean las dependencias y se conectan.
// Cada clase recibe lo que necesita por constructor (inyección de dependencias), así que
// para probar basta con pasar sustitutos en `overrides` (por ejemplo, un pool en memoria).
const { TransactionManager, createPool, createAuthMiddleware, SessionChecker } = require('@tienda/shared');
const { config } = require('./config/env');
const { logger } = require('./config/logger');

const { InventoryRepository } = require('./repositories/InventoryRepository');
const { OrderRepository } = require('./repositories/OrderRepository');
const { PaymentRepository } = require('./repositories/PaymentRepository');
const { CatalogClient } = require('./infrastructure/clients/CatalogClient');
const { NullNotifier } = require('./infrastructure/events/EventBusNotifier');
const { SimulatedCardGateway } = require('./domain/payment/SimulatedCardGateway');
const { InventoryService } = require('./services/InventoryService');
const { OrderService } = require('./services/OrderService');
const { CheckoutService } = require('./services/CheckoutService');
const { PaymentService } = require('./services/PaymentService');
const { InventoryController } = require('./controllers/InventoryController');
const { OrderController } = require('./controllers/OrderController');
const { PaymentController } = require('./controllers/PaymentController');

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

    // ---- servicios de negocio ----
    const comun = { transactions, notifier, logger };
    const inventoryService = new InventoryService({ inventoryRepository, catalogClient, ...comun });
    const orderService = new OrderService({ orderRepository, inventoryRepository, paymentRepository, ...comun });
    const checkoutService = new CheckoutService({
        paymentGateway, catalogClient, orderRepository, inventoryRepository, paymentRepository, ...comun
    });
    const paymentService = new PaymentService({ paymentRepository, paymentGateway });

    // ---- controladores HTTP ----
    return {
        config,
        logger,
        pool,
        auth,
        sessionChecker,
        inventoryController: new InventoryController({ inventoryService }),
        orderController: new OrderController({ orderService }),
        paymentController: new PaymentController({ checkoutService, paymentService })
    };
}

module.exports = { buildContainer };
