const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createCatalogServer } = require('../services/catalog/src/app');
const { MemoryCacheStore } = require('../services/catalog/src/infrastructure/cache/CacheStore');
const { assertHttpError } = require('./assert-http-error.cjs');
const { authHeader } = require('./test-tokens.cjs');

test('Catalog valida antes de BEGIN y traduce errores PostgreSQL sin exponer datos internos', { timeout: 5000 }, async () => {
    const transaction = [];
    const releases = [];
    let queryError;
    let opened = 0;
    const pool = {
        async query() {
            if (queryError) throw queryError;
            return { rows: [], rowCount: 0 };
        },
        async connect() {
            opened++;
            return {
                async query(sql) {
                    transaction.push(sql.trim().split(/\s/)[0]);
                    if (sql === 'BEGIN' || sql === 'ROLLBACK') return;
                    throw Object.assign(new Error('password=ficticio SELECT datos_privados'), { code: '23503' });
                },
                release(error) { releases.push(error); }
            };
        }
    };
    // Dependencias sustitutas inyectadas en la fábrica: pool falso, Sales sin stock y caché en memoria.
    const salesClient = {
        async stockDeVariantes(ids) { return new Map(ids.map(id => [id, 0])); },
        async registrarStockInicial() { return { creadas: 0 }; },
        async notificarInventario() {}
    };
    const { server } = createCatalogServer({ pool, salesClient, cache: new MemoryCacheStore() });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');

    try {
        const url = 'http://127.0.0.1:' + server.address().port;
        const post = (body, rol = 'admin') => fetch(url + '/api/productos', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeader(rol) },
            body
        });
        const payload = {
            categoria_id: 1,
            nombre: 'Prenda de prueba',
            precio: '20.50',
            variantes: [{ talla: 'M', color: 'a'.repeat(51), stock: 1 }]
        };
        await assertHttpError(await post('{}', null), 401);
        await assertHttpError(await post('{}', 'cliente'), 403);
        const tooLong = await assertHttpError(await post(JSON.stringify(payload)), 400);
        assert.match(tooLong.message, /color.*50/);
        await assertHttpError(await post('{"password":"ficticio"'), 400);
        await assertHttpError(await post(JSON.stringify({ ...payload, precio: false })), 400);
        const rutaAdmin = url + '/api/productos/administracion';
        await assertHttpError(await fetch(rutaAdmin), 401);
        await assertHttpError(await fetch(rutaAdmin, { headers: authHeader('cliente') }), 403);
        const listado = await fetch(rutaAdmin, { headers: authHeader('admin') });
        assert.equal(listado.status, 200);
        assert.deepEqual(await listado.json(), []);
        await assertHttpError(await fetch(url + '/api/productos/2147483648'), 400);
        await assertHttpError(await fetch(url + '/api/productos/3'), 404);
        await assertHttpError(await fetch(url + '/ruta-inexistente'), 404);
        assert.equal(opened, 0);

        payload.variantes[0].color = 'á'.repeat(50);
        const foreignKey = await assertHttpError(await post(JSON.stringify(payload)), 400);
        assert.doesNotMatch(JSON.stringify(foreignKey), /ficticio|datos_privados|SELECT/);
        assert.deepEqual(transaction, ['BEGIN', 'INSERT', 'ROLLBACK']);
        assert.deepEqual(releases, [undefined]);

        for (const [code, status] of [['23505', 409], ['ECONNREFUSED', 503], ['XX000', 500]]) {
            queryError = Object.assign(new Error('token=ficticio SELECT datos_privados'), { code });
            const body = await assertHttpError(await fetch(url + '/api/categorias'), status);
            assert.doesNotMatch(JSON.stringify(body), /ficticio|datos_privados|SELECT/);
        }
    } finally {
        await new Promise(resolve => server.close(resolve));
    }
});
