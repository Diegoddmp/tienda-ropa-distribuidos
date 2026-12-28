// NUEVO: pruebas de las rutas existentes y Socket.IO real, sin escrituras en PostgreSQL.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { tokens, authHeader } = require('../scripts/test-tokens.cjs');
const { io } = require('../client/node_modules/socket.io-client');
const { createMemoryServer } = require('./support/memory-server.cjs');
const { assertHttpError } = require('../scripts/assert-http-error.cjs');

test('inventario y pedidos: transacciones, seguridad y eventos', { timeout: 15000 }, async (t) => {
  const server = await createMemoryServer();
  // Sales publica cada evento en el bus de eventos; se registra qué consulta SQL fue la última.
  const emissions = [];
  const publicar = server.eventBus.publicar.bind(server.eventBus);
  server.eventBus.publicar = (mensaje) => {
    emissions.push({ event: mensaje.evento, query: server.state.log.at(-1) });
    return publicar(mensaje);
  };
  // admin: sala "admins"; cliente: dueño de los pedidos; otro: otro cliente; anonimo: sin token.
  const clients = {
    admin: io(server.url, { autoConnect: false, auth: { token: tokens.admin } }),
    cliente: io(server.url, { autoConnect: false, auth: { token: tokens.cliente } }),
    otro: io(server.url, { autoConnect: false, auth: { token: tokens.otroCliente } }),
    anonimo: io(server.url, { autoConnect: false })
  };
  const all = Object.values(clients);
  t.after(async () => { all.forEach((client) => client.disconnect()); await server.close(); });
  await Promise.all(all.map(async (client) => { const ready = once(client, 'connect'); client.connect(); await ready; }));
  const request = (route, method = 'GET', body, rol = 'admin') => fetch(`${server.url}/api${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), ...authHeader(rol) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const comprar = (body) => request('/pagos/checkout', 'POST', { ...body,
    entrega: { lat: -0.19, lng: -78.47, direccion: 'Calle de prueba 123', telefono: '0990000000', tipo_envio: 'normal' }, tarjeta: { numero: '4242424242424242', titular: 'Cliente Prueba', vencimiento: '12/30', cvv: '123' }
  }, 'cliente');
  const noRecibe = (client, event) => {
    let count = 0;
    const handler = () => count++;
    client.on(event, handler);
    return async () => { await new Promise((resolve) => setTimeout(resolve, 60)); client.off(event, handler); return count; };
  };

  await t.test('seguridad: rutas protegidas responden 401 sin token y 403 sin rol', async () => {
    await assertHttpError(await request('/inventario/variante/1', 'PATCH', { stock: 4 }, null), 401);
    await assertHttpError(await request('/inventario/variante/1', 'PATCH', { stock: 4 }, 'cliente'), 403);
    await assertHttpError(await request('/pedidos', 'GET', undefined, null), 401);
    await assertHttpError(await request('/pedidos', 'POST', { items: [{ variante_id: 1, cantidad: 1 }] }, null), 401);
    const invalido = await fetch(`${server.url}/api/pedidos`, { headers: { Authorization: 'Bearer token.falso.x' } });
    await assertHttpError(invalido, 401);
    await assertHttpError(await request('/pedidos', 'POST', { items: [{ variante_id: 1, cantidad: 1 }] }, 'cliente'), 405);
    assert.equal(server.state.orders.length, 0);
    assert.equal(server.state.stock, 8);
    // El inventario se puede consultar sin sesión (catálogo público).
    assert.equal((await request('/inventario', 'GET', undefined, null)).status, 200);
  });

  await t.test('Socket.IO rechaza un token inválido en el handshake', async () => {
    const intruso = io(server.url, { autoConnect: false, auth: { token: 'token.falso.x' }, reconnection: false });
    const fallo = once(intruso, 'connect_error');
    intruso.connect();
    const [error] = await fallo;
    assert.equal(error.message, 'No autorizado');
    intruso.disconnect();
  });

  await t.test('ajuste: todos reciben inventory:update después del COMMIT', async () => {
    const updates = all.map((client) => once(client, 'inventory:update'));
    const response = await request('/inventario/variante/1', 'PATCH', { stock: 4, motivo: 'Prueba en memoria' });
    assert.equal(response.status, 200);
    await Promise.all(updates);
    assert.equal(server.state.log.at(-1), 'COMMIT');
    assert.equal(emissions.find((event) => event.event === 'inventory:update').query, 'COMMIT');
    assert.equal(server.state.movements.length, 1);
    assert.equal(server.state.movements[0].at(-1), 1, 'el movimiento registra al administrador');
    const snapshots = await Promise.all([1, 2].map(async () => (await request('/inventario')).json()));
    assert.deepEqual(snapshots.map((items) => items[0].stock), [4, 4]);
  });

  await t.test('validación: rechaza negativos y decimales sin emitir eventos', async () => {
    const contar = noRecibe(clients.admin, 'inventory:update');
    for (const stock of [-1, 1.5, '3']) assert.equal((await request('/inventario/variante/1', 'PATCH', { stock })).status, 400);
    assert.equal(await contar(), 0); assert.equal(server.state.stock, 4);
  });

  await t.test('ROLLBACK: un COMMIT fallido no publica inventory:update', async () => {
    server.state.failCommit = true;
    const contar = noRecibe(clients.admin, 'inventory:update');
    assert.equal((await request('/inventario/variante/1', 'PATCH', { stock: 2 })).status, 500);
    assert.equal(await contar(), 0); assert.equal(server.state.stock, 4); assert.equal(server.state.log.at(-1), 'ROLLBACK');
    server.state.failCommit = false;
  });

  await t.test('compra: guarda al usuario y order:new llega solo al admin y al dueño', async () => {
    const recibidos = [once(clients.admin, 'order:new'), once(clients.cliente, 'order:new')];
    const contarOtro = noRecibe(clients.otro, 'order:new');
    const contarAnonimo = noRecibe(clients.anonimo, 'order:new');
    const updates = all.map((client) => once(client, 'inventory:update'));
    const response = await comprar({ items: [{ variante_id: 1, cantidad: 1 }] });
    assert.equal(response.status, 201);
    const { pedido } = await response.json();
    assert.equal(pedido.usuario_id, '2');
    assert.equal(pedido.nombre_cliente, 'Cliente de prueba', 'usa el nombre del token si no se envía');
    const events = await Promise.all(recibidos);
    await Promise.all(updates);
    assert.equal(events[0][0].pedido.id, 1); assert.equal(events[1][0].pedido.id, 1);
    assert.equal(await contarOtro(), 0); assert.equal(await contarAnonimo(), 0);
    assert.equal(server.state.stock, 3); assert.equal(server.state.log.at(-1), 'COMMIT');
  });

  await t.test('pedidos ajenos: el cliente ve solo los suyos y no puede abrir los de otro', async () => {
    assert.equal((await (await request('/pedidos', 'GET', undefined, 'cliente')).json()).length, 1);
    assert.equal((await (await request('/pedidos', 'GET', undefined, 'otroCliente')).json()).length, 0);
    assert.equal((await (await request('/pedidos', 'GET', undefined, 'admin')).json()).length, 1);
    assert.equal((await request('/pedidos/1', 'GET', undefined, 'cliente')).status, 200);
    await assertHttpError(await request('/pedidos/1', 'GET', undefined, 'otroCliente'), 403);
    await assertHttpError(await request('/pedidos/1/estado', 'PATCH', { estado: 'cancelado' }, 'otroCliente'), 403);
    await assertHttpError(await request('/pedidos/1/estado', 'PATCH', { estado: 'preparando' }, 'cliente'), 403);
  });

  await t.test('estados: transiciones válidas, historial y rechazo de saltos', async () => {
    await assertHttpError(await request('/pedidos/1/estado', 'PATCH', { estado: 'entregado' }), 409);
    await assertHttpError(await request('/pedidos/1/estado', 'PATCH', { estado: 'pendiente' }), 409);
    for (const estado of ['preparando']) {
      const updates = [once(clients.admin, 'order:status'), once(clients.cliente, 'order:status')];
      assert.equal((await request('/pedidos/1/estado', 'PATCH', { estado })).status, 200);
      const events = await Promise.all(updates);
      assert.equal(events[0][0].id, 1); assert.equal(events[1][0].estado, estado);
      assert.equal((await (await request('/pedidos/1')).json()).pedido.estado, estado);
    }
    await assertHttpError(await request('/pedidos/1/estado', 'PATCH', { estado: 'enviado' }), 409); // Solo sale con un reparto.
    server.state.orders[0].estado = 'enviado';
    // Un pedido enviado ya no se puede cancelar.
    const cancelarEnviado = await assertHttpError(await request('/pedidos/1/estado', 'PATCH', { estado: 'cancelado' }), 409);
    assert.match(cancelarEnviado.detail, /entregado/);
    assert.equal((await request('/pedidos/1/estado', 'PATCH', { estado: 'entregado' })).status, 200);
    await assertHttpError(await request('/pedidos/1/estado', 'PATCH', { estado: 'cancelado' }), 409);
    assert.deepEqual(server.state.history.map((h) => [h[1], h[2], h[3]]),
      [['pendiente', 'preparando', 1], ['enviado', 'entregado', 1]]);
    assert.equal((await request('/pedidos/1/estado', 'PATCH', { estado: 'inexistente' })).status, 400);
    assert.equal(server.state.stock, 3, 'cambiar estados no toca el stock');
  });

  await t.test('cancelación: el cliente cancela su pedido pendiente y el stock vuelve en la misma transacción', async () => {
    const compra = await comprar({ items: [{ variante_id: 1, cantidad: 2 }] });
    const { pedido } = await compra.json();
    assert.equal(server.state.stock, 1);

    const stock = all.map((client) => once(client, 'inventory:update'));
    const response = await request(`/pedidos/${pedido.id}/estado`, 'PATCH', { estado: 'cancelado', observacion: 'Ya no lo necesito' }, 'cliente');
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.pedido.estado, 'cancelado');
    assert.deepEqual(body.devoluciones, [{ variante_id: 1, cantidad: 2, stock_nuevo: 3 }]);
    await Promise.all(stock);
    assert.equal(server.state.stock, 3);
    const devolucion = server.state.movements.at(-1);
    assert.deepEqual(devolucion.slice(0, 6), [1, String(pedido.id), 2, 2, 1, 3]);
    assert.equal(server.state.log.at(-1), 'COMMIT');

    // Cancelar dos veces no devuelve stock dos veces.
    await assertHttpError(await request(`/pedidos/${pedido.id}/estado`, 'PATCH', { estado: 'cancelado' }, 'cliente'), 409);
    await assertHttpError(await request(`/pedidos/${pedido.id}/estado`, 'PATCH', { estado: 'cancelado' }), 409);
    assert.equal(server.state.stock, 3);
  });

  await t.test('cancelación con fallo: ROLLBACK deja el pedido y el stock como estaban', async () => {
    const compra = await comprar({ items: [{ variante_id: 1, cantidad: 1 }] });
    const { pedido } = await compra.json();
    assert.equal(server.state.stock, 2);
    server.state.failCommit = true;
    const contar = noRecibe(clients.admin, 'order:status');
    await assertHttpError(await request(`/pedidos/${pedido.id}/estado`, 'PATCH', { estado: 'cancelado' }), 500);
    server.state.failCommit = false;
    assert.equal(server.state.log.at(-1), 'ROLLBACK');
    assert.equal(await contar(), 0);
    assert.equal(server.state.stock, 2);
    assert.equal((await (await request(`/pedidos/${pedido.id}`)).json()).pedido.estado, 'pendiente');
  });

  await t.test('Sales devuelve errores controlados y descarta la conexión si falla el rollback', async () => {
    await assertHttpError(await request('/pedidos/999'), 404);
    await assertHttpError(await request('/pedidos/9999999999999999999'), 400);
    await assertHttpError(await request('/inventario/producto/invalido'), 400);
    const body = { nombre_cliente: 'Prueba', items: [{ variante_id: 1, cantidad: 1000 }] };
    const stockError = await assertHttpError(await comprar(body), 409);
    assert.match(stockError.detail, /La cantidad solicitada supera el stock disponible.*No se realizó ningún cobro/);
    assert.equal(server.state.releases.at(-1), undefined);

    server.state.failCommit = true;
    server.state.failRollback = true;
    const response = await assertHttpError(await request('/inventario/variante/1', 'PATCH', { stock: 2 }), 500);
    assert.doesNotMatch(JSON.stringify(response), /simulado|ROLLBACK|COMMIT/);
    assert.equal(server.state.log.at(-1), 'ROLLBACK');
    assert.match(server.state.releases.at(-1).message, /ROLLBACK/);
    server.state.failCommit = false;
    server.state.failRollback = false;
  });
});

test('Socket.IO desconecta una sesión abierta al llegar la expiración', { timeout: 6500 }, async (t) => {
  const server = await createMemoryServer();
  const { firmarToken } = require('../services/auth/src/infrastructure/security/JwtTokenSigner');
  const anterior = process.env.JWT_EXPIRES_IN;
  process.env.JWT_EXPIRES_IN = '3s';
  const token = firmarToken({ id: 2, rol: 'cliente', nombre: 'Cliente' });
  if (anterior == null) delete process.env.JWT_EXPIRES_IN;
  else process.env.JWT_EXPIRES_IN = anterior;
  const cliente = io(server.url, { autoConnect: false, reconnection: false, auth: { token } });
  t.after(async () => { cliente.disconnect(); await server.close(); });
  const conectado = once(cliente, 'connect');
  cliente.connect();
  await conectado;
  const [motivo] = await once(cliente, 'disconnect');
  assert.equal(motivo, 'io server disconnect');
  const rechazado = once(cliente, 'connect_error');
  cliente.connect();
  assert.equal((await rechazado)[0].data.status, 401);
});
