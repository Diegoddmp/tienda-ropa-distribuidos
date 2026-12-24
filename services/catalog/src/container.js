// Composition Root de Catalog: el ÚNICO lugar donde se crean las dependencias y se conectan.
// Cada clase recibe lo que necesita por constructor (inyección de dependencias), así que
// para probar basta con pasar sustitutos en `overrides` (pool en memoria, Sales falso, caché).
const { TransactionManager, createPool, createAuthMiddleware, SessionChecker } = require('@tienda/shared');
const { config } = require('./config/env');
const { logger } = require('./config/logger');

const { CategoryRepository } = require('./repositories/CategoryRepository');
const { ProductRepository } = require('./repositories/ProductRepository');
const { VariantRepository } = require('./repositories/VariantRepository');
const { InventoryJobRepository } = require('./repositories/InventoryJobRepository');
const { CachedCategoryRepository } = require('./repositories/cached/CachedCategoryRepository');
const { CachedProductRepository } = require('./repositories/cached/CachedProductRepository');
const { CachedVariantRepository } = require('./repositories/cached/CachedVariantRepository');
const { CacheAside } = require('./infrastructure/cache/CacheAside');
const { NoCacheStore } = require('./infrastructure/cache/CacheStore');
const { RedisCacheStore } = require('./infrastructure/cache/RedisCacheStore');
const { SalesClient } = require('./infrastructure/clients/SalesClient');
const { InventorySyncService } = require('./services/InventorySyncService');
const { CatalogQueryService } = require('./services/CatalogQueryService');
const { ProductAdminService } = require('./services/ProductAdminService');
const { VariantAdminService } = require('./services/VariantAdminService');
const { CategoryService } = require('./services/CategoryService');
const { ProductController } = require('./controllers/ProductController');
const { VariantController } = require('./controllers/VariantController');
const { CategoryController } = require('./controllers/CategoryController');
const { InternalController } = require('./controllers/InternalController');

// Redis si hay REDIS_URL; si no, Null Object (sin caché, siempre PostgreSQL).
function createCacheStore() {
    return config.redisUrl ? new RedisCacheStore({ url: config.redisUrl }).conectar() : new NoCacheStore();
}

/**
 * @param {{ pool?, salesClient?, cache?, sessionChecker? }} [overrides]
 *   cache: un CacheStore (RedisCacheStore, MemoryCacheStore o NoCacheStore).
 */
function buildContainer(overrides = {}) {
    // ---- infraestructura ----
    const pool = overrides.pool || createPool({ logger });
    const transactions = new TransactionManager({ pool, logger });
    const salesClient = overrides.salesClient || new SalesClient({ baseUrl: config.salesUrl, logger });
    const cacheStore = overrides.cache || createCacheStore();
    const cache = new CacheAside({ store: cacheStore, ttlSeconds: config.cacheTtlSeconds, logger });
    const sessionChecker = overrides.sessionChecker || new SessionChecker();
    const auth = createAuthMiddleware({ sessionChecker });

    // ---- repositorios (los de lectura pública, decorados con caché) ----
    const categoryRepository = new CachedCategoryRepository({ inner: new CategoryRepository({ pool }), cache });
    const productRepository = new CachedProductRepository({ inner: new ProductRepository({ pool }), cache });
    const variantRepository = new CachedVariantRepository({ inner: new VariantRepository({ pool }), cache });
    const inventoryJobRepository = new InventoryJobRepository({ pool });

    // ---- servicios de negocio ----
    const inventorySyncService = new InventorySyncService({
        inventoryJobRepository, productRepository, variantRepository, salesClient, transactions, logger
    });
    const catalogQueryService = new CatalogQueryService({ productRepository, variantRepository, salesClient });
    const productAdminService = new ProductAdminService({
        productRepository, variantRepository, inventorySync: inventorySyncService, transactions, logger
    });
    const variantAdminService = new VariantAdminService({
        productRepository, variantRepository, inventorySync: inventorySyncService, salesClient, transactions
    });
    const categoryService = new CategoryService({ categoryRepository });

    // ---- controladores HTTP ----
    return {
        config,
        logger,
        pool,
        cacheStore,
        auth,
        sessionChecker,
        inventorySyncService,
        productController: new ProductController({ catalogQueryService, productAdminService }),
        variantController: new VariantController({ catalogQueryService, variantAdminService }),
        categoryController: new CategoryController({ categoryService }),
        internalController: new InternalController({ catalogQueryService })
    };
}

module.exports = { buildContainer };
