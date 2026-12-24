// Pruebas del decorador con caché (cache-aside) con un almacén en memoria.
// Ejecutar: npm test --prefix services/catalog
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CacheAside } = require('../src/infrastructure/cache/CacheAside');
const { MemoryCacheStore, NoCacheStore } = require('../src/infrastructure/cache/CacheStore');
const { CachedProductRepository } = require('../src/repositories/cached/CachedProductRepository');
const { CachedCategoryRepository } = require('../src/repositories/cached/CachedCategoryRepository');

function loggerFalso() {
    const registros = [];
    const registrar = (level) => (message, meta) => registros.push({ level, message, ...meta });
    return { registros, info: registrar('info'), warn: registrar('warn'), error: registrar('error') };
}

function productosFalsos() {
    const llamadas = { listarPublicos: 0, obtenerPublico: 0 };
    const inner = {
        llamadas,
        async listarPublicos() {
            llamadas.listarPublicos++;
            return [{ id: 1, nombre: 'Camisa', precio: '20.00', variantes: [{ id: 10, talla: 'M', color: 'Azul' }] }];
        },
        async obtenerPublico(id) {
            llamadas.obtenerPublico++;
            return Number(id) === 1 ? { id: 1, nombre: 'Camisa', creado_en: new Date('2026-01-01T00:00:00Z') } : null;
        },
        async actualizar(id) { return { id: Number(id), nombre: 'Nueva' }; },
        async habilitarInventario() {}
    };
    return inner;
}

test('guarda las lecturas públicas y responde lo mismo que PostgreSQL', async () => {
    const store = new MemoryCacheStore();
    const inner = productosFalsos();
    const repo = new CachedProductRepository({ inner, cache: new CacheAside({ store, ttlSeconds: 60, logger: loggerFalso() }) });

    const primera = await repo.listarPublicos();
    primera[0].variantes[0].stock = 5; // el servicio agrega el stock de Sales a la respuesta
    const segunda = await repo.listarPublicos();
    assert.equal(inner.llamadas.listarPublicos, 1);
    assert.deepEqual(segunda, [{ id: 1, nombre: 'Camisa', precio: '20.00', variantes: [{ id: 10, talla: 'M', color: 'Azul' }] }]);
    assert.ok(await store.get('catalog:productos:publicos'));

    // Las fechas llegan como texto ISO, igual que las serializa res.json().
    await repo.obtenerPublico('1');
    assert.deepEqual(await repo.obtenerPublico('1'), { id: 1, nombre: 'Camisa', creado_en: '2026-01-01T00:00:00.000Z' });
    assert.equal(inner.llamadas.obtenerPublico, 1);

    // Un producto inexistente no se guarda (no se fija un 404).
    assert.equal(await repo.obtenerPublico('2'), null);
    assert.equal(await repo.obtenerPublico('2'), null);
    assert.equal(inner.llamadas.obtenerPublico, 3);
});

test('cada escritura invalida las claves relacionadas', async () => {
    const store = new MemoryCacheStore();
    const cache = new CacheAside({ store, ttlSeconds: 60, logger: loggerFalso() });
    const inner = productosFalsos();
    const repo = new CachedProductRepository({ inner, cache });

    await repo.listarPublicos();
    await repo.obtenerPublico('1');
    await repo.actualizar('1', {});
    assert.equal(await store.get('catalog:productos:publicos'), null);
    assert.equal(await store.get('catalog:productos:detalle:1'), null);
    await repo.listarPublicos();
    assert.equal(inner.llamadas.listarPublicos, 2);

    // Las categorías invalidan su listado y el de productos (que muestra el nombre de categoría).
    const categorias = new CachedCategoryRepository({
        inner: { async listar() { return [{ id: 1, nombre: 'Camisas' }]; }, async eliminar() { return { id: 1 }; } },
        cache
    });
    await categorias.listar();
    await categorias.eliminar(1);
    assert.equal(await store.get('catalog:categorias:lista'), null);
    assert.equal(await store.get('catalog:productos:publicos'), null);
});

test('respeta el TTL', async () => {
    let ahora = 0;
    const store = new MemoryCacheStore({ ahora: () => ahora });
    const inner = productosFalsos();
    const repo = new CachedProductRepository({ inner, cache: new CacheAside({ store, ttlSeconds: 60, logger: loggerFalso() }) });
    await repo.listarPublicos();
    ahora = 59_000;
    await repo.listarPublicos();
    assert.equal(inner.llamadas.listarPublicos, 1);
    ahora = 60_000;
    await repo.listarPublicos();
    assert.equal(inner.llamadas.listarPublicos, 2);
});

test('si la caché falla se consulta PostgreSQL y se registra una sola vez', async () => {
    const roto = {
        nombre: 'redis',
        async get() { throw new Error('ECONNREFUSED'); },
        async set() { throw new Error('ECONNREFUSED'); },
        async del() { throw new Error('ECONNREFUSED'); }
    };
    const logger = loggerFalso();
    const inner = productosFalsos();
    const cache = new CacheAside({ store: roto, ttlSeconds: 60, logger });
    const repo = new CachedProductRepository({ inner, cache });

    assert.equal((await repo.listarPublicos()).length, 1);
    assert.equal((await repo.listarPublicos()).length, 1);
    assert.deepEqual(await repo.actualizar('1', {}), { id: 1, nombre: 'Nueva' });
    assert.equal(inner.llamadas.listarPublicos, 2);
    const caidas = logger.registros.filter((r) => r.event === 'dependency_unavailable');
    assert.equal(caidas.length, 1);
    assert.equal(caidas[0].dependency, 'redis');

    // Cuando vuelve a responder se registra la recuperación.
    roto.get = async () => null;
    roto.set = async () => {};
    await repo.listarPublicos();
    assert.equal(logger.registros.filter((r) => r.event === 'dependency_ready').length, 1);
});

test('sin REDIS_URL (NoCacheStore) siempre consulta PostgreSQL', async () => {
    const inner = productosFalsos();
    const repo = new CachedProductRepository({ inner, cache: new CacheAside({ store: new NoCacheStore(), ttlSeconds: 60, logger: loggerFalso() }) });
    await repo.listarPublicos();
    await repo.listarPublicos();
    assert.equal(inner.llamadas.listarPublicos, 2);
});
