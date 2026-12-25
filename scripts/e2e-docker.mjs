// Recorrido de extremo a extremo contra un proyecto Docker de PRUEBA (datos ficticios).
// Nunca lo ejecutes contra la tienda con datos reales: crea productos, pedidos y pagos.
//   $env:ADMIN_CORREO='admin@tienda.test'; $env:ADMIN_PASSWORD='<la del admin de prueba>'
//   node scripts/e2e-docker.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const API = process.env.API_URL || 'http://localhost:3000';
// Consola de administración: único acceso a los logs (la API de la tienda no los publica).
const CONSOLA = process.env.CONSOLA_URL || 'http://localhost:5175';
const ADMIN = { correo: process.env.ADMIN_CORREO, password: process.env.ADMIN_PASSWORD };
if (!ADMIN.correo || !ADMIN.password) throw new Error('Define ADMIN_CORREO y ADMIN_PASSWORD del administrador de prueba');

const resultados = [];
async function paso(nombre, fn) {
  try {
    await fn();
    resultados.push(['OK', nombre]);
    console.log(`✔ ${nombre}`);
  } catch (error) {
    resultados.push(['FALLO', nombre]);
    console.log(`✖ ${nombre}\n   ${error.message}`);
  }
}

async function api(ruta, opciones) {
  return pedir(API, ruta, opciones);
}

async function consola(ruta, opciones) {
  return pedir(CONSOLA, ruta, opciones);
}

async function pedir(base, ruta, { token, method = 'GET', body, headers = {} } = {}) {
  const r = await fetch(base + ruta, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const datos = await r.json().catch(() => null);
  return { status: r.status, datos, requestId: r.headers.get('x-request-id'), headers: r.headers };
}

const tarjeta = (numero) => ({ numero, titular: 'Cliente Prueba', vencimiento: '12/30', cvv: numero.startsWith('37') ? '1234' : '123' });
const sufijo = Date.now().toString(36);
let admin; let cliente; let otro; let producto; let variante; let pedidoPagado; let ridPago;

await paso('Gateway listo con los servicios', async () => {
  const r = await api('/health/ready');
  assert.equal(r.status, 200);
  assert.deepEqual(r.datos.services, { auth: 'ready', catalog: 'ready', sales: 'ready' });
});

await paso('Login de administrador y registro de clientes', async () => {
  const a = await api('/api/auth/login', { method: 'POST', body: ADMIN });
  assert.equal(a.status, 200, JSON.stringify(a.datos));
  admin = a.datos.token;
  const c = await api('/api/auth/registro', { method: 'POST', body: { nombre: 'Cliente', apellido: 'E2E', correo: `cliente.${sufijo}@tienda.test`, password: 'Clave12345' } });
  assert.equal(c.status, 201, JSON.stringify(c.datos));
  assert.equal(c.datos.usuario.rol, 'cliente');
  cliente = c.datos.token;
  const o = await api('/api/auth/registro', { method: 'POST', body: { nombre: 'Otro', correo: `otro.${sufijo}@tienda.test`, password: 'Clave12345', rol: 'administrador' } });
  assert.equal(o.datos.usuario.rol, 'cliente', 'el registro público nunca asigna administrador');
  otro = o.datos.token;
});

await paso('Crear producto (Catalog) registra el stock inicial en Sales', async () => {
  const cats = await api('/api/categorias');
  const r = await api('/api/productos', {
    token: admin, method: 'POST',
    body: { categoria_id: cats.datos[0].id, nombre: `Camiseta E2E ${sufijo}`, descripcion: 'Producto ficticio de prueba', precio: 19.9, variantes: [{ talla: 'M', color: 'Negro', stock: 1 }, { talla: 'L', color: 'Blanco', stock: 10 }] },
  });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  producto = r.datos.producto;
  const lista = await api('/api/productos');
  assert.equal(lista.headers.get('x-stock-disponible'), 'true');
  const p = lista.datos.find((x) => x.id === producto.id);
  assert.deepEqual(p.variantes.map((v) => v.stock), [1, 10]);
  variante = p.variantes;
  const inv = await api(`/api/inventario/producto/${producto.id}`);
  assert.equal(inv.datos.length, 2);
  assert.equal(inv.datos[0].producto, producto.nombre);
});

await paso('El cliente no puede crear productos ni leer logs', async () => {
  assert.equal((await api('/api/productos', { token: cliente, method: 'POST', body: {} })).status, 403);
  assert.equal((await consola('/api/logs', { token: cliente })).status, 403);
  assert.equal((await consola('/api/logs')).status, 401);
});

await paso('Los logs no están en la API de la tienda; solo en la consola de administración', async () => {
  assert.equal((await api('/api/logs', { token: admin })).status, 404);
  assert.equal((await api('/api/logs/resumen', { token: admin })).status, 404);
  const login = await consola('/api/auth/login', { method: 'POST', body: ADMIN });
  assert.equal(login.status, 200, JSON.stringify(login.datos));
  assert.equal(login.datos.usuario.rol, 'administrador');
  assert.equal((await consola('/api/logs?limite=1', { token: login.datos.token })).status, 200);
  // La consola no reenvía nada de la tienda ni el registro de cuentas.
  for (const ruta of ['/api/productos', '/api/pedidos', '/api/auth/registro']) {
    assert.equal((await consola(ruta, { token: login.datos.token })).status, 404, ruta);
  }
  assert.equal((await consola('/api/auth/logout', { method: 'POST', token: login.datos.token })).status, 204);
});

await paso('Pago rechazado: 402, sin pedido ni descuento de stock', async () => {
  const r = await api('/api/pagos/checkout', { token: cliente, method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
    body: { items: [{ variante_id: variante[1].id, cantidad: 2 }], entrega: { lat: -0.19, lng: -78.47, direccion: 'Calle de prueba 123', telefono: '0990000000', tipo_envio: 'hoy' }, tarjeta: tarjeta('4000000000009995') } });
  assert.equal(r.status, 402);
  assert.equal(r.datos.pago.estado, 'rechazado');
  assert.equal(r.datos.pago.monto, '39.80');
  const inv = await api(`/api/inventario/producto/${producto.id}`);
  assert.equal(inv.datos[1].stock, 10);
});

await paso('Pago aprobado: total del servidor, pedido y stock; reintento idempotente', async () => {
  const clave = randomUUID();
  const body = { items: [{ variante_id: variante[1].id, cantidad: 3, precio: 0.01 }], total: 0.03, entrega: { lat: -0.19, lng: -78.47, direccion: 'Calle de prueba 123', telefono: '0990000000', tipo_envio: 'hoy' }, tarjeta: tarjeta('4242424242424242') };
  const r = await api('/api/pagos/checkout', { token: cliente, method: 'POST', headers: { 'Idempotency-Key': clave }, body });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  assert.equal(r.datos.pago.monto, '59.70');
  assert.equal(r.datos.pedido.estado_pago, 'aprobado');
  pedidoPagado = r.datos.pedido;
  ridPago = r.requestId;
  const repetido = await api('/api/pagos/checkout', { token: cliente, method: 'POST', headers: { 'Idempotency-Key': clave }, body });
  assert.equal(repetido.status, 200);
  assert.equal(repetido.datos.repetido, true);
  assert.equal(repetido.datos.pedido.id, pedidoPagado.id);
  const inv = await api(`/api/inventario/producto/${producto.id}`);
  assert.equal(inv.datos[1].stock, 7, 'descuenta una sola vez');
});

await paso('Doble clic simultáneo con la misma clave: un solo pedido', async () => {
  const clave = randomUUID();
  const enviar = () => api('/api/pagos/checkout', { token: cliente, method: 'POST', headers: { 'Idempotency-Key': clave },
    body: { items: [{ variante_id: variante[1].id, cantidad: 1 }], entrega: { lat: -0.19, lng: -78.47, direccion: 'Calle de prueba 123', telefono: '0990000000', tipo_envio: 'hoy' }, tarjeta: tarjeta('5555555555554444') } });
  const [a, b] = await Promise.all([enviar(), enviar()]);
  assert.deepEqual([a.status, b.status].sort(), [200, 201]);
  assert.equal(a.datos.pedido.id, b.datos.pedido.id);
  const inv = await api(`/api/inventario/producto/${producto.id}`);
  assert.equal(inv.datos[1].stock, 6);
});

await paso('Última unidad: dos compras simultáneas, una aprobada y otra 409 sin cobro', async () => {
  const comprar = (token) => api('/api/pagos/checkout', { token, method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
    body: { items: [{ variante_id: variante[0].id, cantidad: 1 }], entrega: { lat: -0.19, lng: -78.47, direccion: 'Calle de prueba 123', telefono: '0990000000', tipo_envio: 'hoy' }, tarjeta: tarjeta('4242424242424242') } });
  const aprobadosDe = async () => (await Promise.all([cliente, otro].map((tk) => api('/api/pagos', { token: tk }))))
    .flatMap((r) => r.datos).filter((p) => p.estado === 'aprobado').length;
  const antes = await aprobadosDe();
  const [a, b] = await Promise.all([comprar(cliente), comprar(otro)]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  assert.match((a.status === 409 ? a : b).datos.detail, /No se realizó ningún cobro/);
  const inv = await api(`/api/inventario/producto/${producto.id}`);
  assert.equal(inv.datos[0].stock, 0);
  assert.equal(await aprobadosDe(), antes + 1, 'solo un pago aprobado por la última unidad');
});

await paso('Pagos y pedidos ajenos: 403', async () => {
  const pagos = await api('/api/pagos', { token: cliente });
  const ref = pagos.datos.find((p) => p.estado === 'aprobado').referencia;
  assert.equal((await api(`/api/pagos/${ref}`, { token: otro })).status, 403);
  assert.equal((await api(`/api/pedidos/${pedidoPagado.id}`, { token: otro })).status, 403);
  assert.equal((await api(`/api/pagos/${ref}`, { token: admin })).status, 200);
});

await paso('Cancelación: devuelve stock una sola vez y reembolso simulado', async () => {
  const r = await api(`/api/pedidos/${pedidoPagado.id}/estado`, { token: cliente, method: 'PATCH', body: { estado: 'cancelado' } });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.pago.estado, 'reembolsado');
  const otra = await api(`/api/pedidos/${pedidoPagado.id}/estado`, { token: admin, method: 'PATCH', body: { estado: 'cancelado' } });
  assert.equal(otra.status, 409);
  const inv = await api(`/api/inventario/producto/${producto.id}`);
  assert.equal(inv.datos[1].stock, 9);
  const detalle = await api(`/api/pedidos/${pedidoPagado.id}`, { token: cliente });
  assert.equal(detalle.datos.pedido.estado_pago, 'reembolsado');
});

await paso('La ruta heredada no crea pedidos ni descuenta inventario', async () => {
  const anteriores = await api('/api/pedidos', { token: cliente });
  const stock = await api(`/api/inventario/producto/${producto.id}`);
  const r = await api('/api/pedidos', { token: cliente, method: 'POST', body: { items: [{ variante_id: variante[1].id, cantidad: 1 }] } });
  assert.equal(r.status, 405);
  assert.deepEqual((await api('/api/pedidos', { token: cliente })).datos, anteriores.datos);
  assert.deepEqual((await api(`/api/inventario/producto/${producto.id}`)).datos, stock.datos);
});

await paso('CRUD de categorías y variantes con permisos y protección del historial', async () => {
  const ruta = '/api/categorias';
  const datos = { nombre: 'Categoría E2E ' + sufijo, descripcion: 'Datos ficticios' };
  assert.equal((await api(ruta, { token: cliente, method: 'POST', body: datos })).status, 403);
  const cat = await api(ruta, { token: admin, method: 'POST', body: datos });
  assert.equal(cat.status, 201);
  const idCategoria = ruta + '/' + cat.datos.id;
  assert.equal((await api(idCategoria)).status, 200);
  assert.equal((await api(idCategoria, { token: admin, method: 'PUT', body: { ...datos, descripcion: 'Editada' } })).datos.descripcion, 'Editada');
  assert.equal((await api(idCategoria, { token: admin, method: 'DELETE' })).status, 204);
  assert.equal((await api(idCategoria)).status, 404);

  const variantesRuta = '/api/productos/' + producto.id + '/variantes';
  const extra = await api(variantesRuta, { token: admin, method: 'POST', body: { talla: 'XS', color: 'Azul', stock: 5 } });
  assert.equal(extra.status, 201, JSON.stringify(extra.datos));
  const varianteRuta = variantesRuta + '/' + extra.datos.id;
  assert.equal((await api(varianteRuta)).datos.stock, 5);
  assert.equal((await api(variantesRuta)).datos.length, 3);
  assert.equal((await api(varianteRuta, { token: admin, method: 'PUT', body: { talla: 'XS', color: 'Verde' } })).datos.color, 'Verde');
  assert.equal((await api(varianteRuta, { token: admin, method: 'DELETE' })).status, 204);
  assert.equal((await api(varianteRuta)).status, 404);
  const inventario = await api('/api/inventario/producto/' + producto.id);
  assert.equal(inventario.datos.some((v) => v.variante_id === extra.datos.id), false);
  const compra = await api('/api/pagos/checkout', {
    method: 'POST', token: cliente, headers: { 'Idempotency-Key': randomUUID() },
    body: { items: [{ variante_id: extra.datos.id, cantidad: 1 }], entrega: { lat: -0.19, lng: -78.47, direccion: 'Calle de prueba 123', telefono: '0990000000', tipo_envio: 'hoy' }, tarjeta: tarjeta('4242424242424242') }
  });
  assert.ok([404, 409].includes(compra.status), String(compra.status));
  assert.equal((await api('/api/categorias/' + producto.categoria_id, { token: admin, method: 'DELETE' })).status, 409);
});

await paso('Errores uniformes y sin datos sensibles', async () => {
  const r = await api('/api/pedidos/abc', { token: cliente });
  assert.equal(r.status, 400);
  for (const k of ['success', 'status', 'error', 'message', 'detail', 'action', 'timestamp', 'mensaje']) assert.ok(k in r.datos, k);
  assert.ok(r.requestId, 'la respuesta de error lleva X-Request-ID');
  const interno = await api('/internal/variantes?ids=1');
  assert.equal(interno.status, 404, 'el Gateway no expone rutas internas');
});

await paso('Request ID correlacionado Gateway ↔ Sales ↔ Catalog en la consola de logs', async () => {
  assert.ok(ridPago);
  let registros = [];
  for (let i = 0; i < 10 && new Set(registros.map((r) => r.service)).size < 3; i++) {
    await new Promise((r) => setTimeout(r, 500));
    registros = (await consola(`/api/logs?requestId=${ridPago}&limite=50`, { token: admin })).datos.registros;
  }
  const servicios = new Set(registros.map((r) => r.service));
  assert.ok(servicios.has('api-gateway') && servicios.has('sales') && servicios.has('catalog'), [...servicios].join(','));
  assert.ok(registros.some((r) => r.event === 'payment_approved'));
  const resumen = await consola('/api/logs/resumen', { token: admin });
  assert.equal(resumen.status, 200);
  assert.ok(resumen.datos.totales.solicitudes > 0);
  assert.ok(resumen.datos.negocio.some((e) => e.nombre === 'payment_approved'));
});

await paso('Cerrar sesión revoca el JWT en Auth, Sales, Catalog y Observability', async () => {
  assert.equal((await api('/api/auth/logout', { method: 'POST', token: admin })).status, 204);
  for (const ruta of ['/api/auth/me', '/api/pedidos']) {
    assert.equal((await api(ruta, { token: admin })).status, 401, ruta);
  }
  assert.equal((await consola('/api/logs', { token: admin })).status, 401, 'consola /api/logs');
  assert.equal((await api('/api/categorias', { token: admin, method: 'POST', body: {} })).status, 401);
  assert.equal((await api('/api/pedidos', { token: cliente })).status, 200);
});

const fallos = resultados.filter(([r]) => r === 'FALLO').length;
console.log(`\n${resultados.length - fallos} aprobadas, ${fallos} fallidas`);
process.exitCode = fallos ? 1 : 0;
