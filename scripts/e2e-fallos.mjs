import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setTimeout as esperar } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';

const proyecto = process.env.PROYECTO_PRUEBA;
const apiUrl = new URL(process.env.API_URL ?? 'http://localhost:3100');
if (!proyecto?.startsWith('tienda-verificacion-') || !['localhost', '127.0.0.1'].includes(apiUrl.hostname) || apiUrl.port === '3000') {
  throw new Error('Se requiere un proyecto aislado tienda-verificacion-* y un puerto local distinto de 3000');
}

function docker(...args) {
  return execFileSync('docker', args, { encoding: 'utf8' }).trim();
}

// Consola de administración del proyecto aislado (publica 5175 en otro puerto local).
const consolaUrl = new URL(process.env.CONSOLA_URL ?? 'http://localhost:5176');
if (!['localhost', '127.0.0.1'].includes(consolaUrl.hostname) || consolaUrl.port === '5175') {
  throw new Error('CONSOLA_URL debe ser local y distinta de 5175 (la consola de la tienda real)');
}

const gateway = proyecto + '-api-gateway-1';
assert.equal(docker('inspect', '-f', '{{index .Config.Labels "com.docker.compose.project"}}', gateway), proyecto);
assert.match(docker('port', gateway, '3000/tcp'), new RegExp(':' + apiUrl.port + '$'));

async function api(ruta, { method = 'GET', token, body, headers } = {}) {
  const r = await fetch(new URL(ruta, apiUrl), {
    method, signal: AbortSignal.timeout(8000),
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: r.status, data: await r.json().catch(() => null), headers: r.headers };
}

async function consola(ruta, { token } = {}) {
  const r = await fetch(new URL(ruta, consolaUrl), {
    signal: AbortSignal.timeout(8000),
    headers: token ? { Authorization: 'Bearer ' + token } : {}
  });
  return { status: r.status, data: await r.json().catch(() => null) };
}

async function hasta(consulta, ms = 25_000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    const result = await consulta().catch(() => null);
    if (result) return result;
    await esperar(400);
  }
  assert.fail('La recuperación no terminó a tiempo');
}

const nombre = (servicio) => proyecto + '-' + servicio + '-1';
async function arrancar(servicio) {
  docker('start', nombre(servicio));
  await hasta(async () => docker('inspect', '-f', '{{.State.Health.Status}}', nombre(servicio)) === 'healthy');
}
async function conCaida(servicio, verificar) {
  docker('stop', nombre(servicio));
  try {
    await verificar();
  } finally {
    await arrancar(servicio);
  }
}

const sesion = await api('/api/auth/login', { method: 'POST', body: { correo: process.env.ADMIN_CORREO, password: process.env.ADMIN_PASSWORD } });
assert.equal(sesion.status, 200);
const token = sesion.data.token;
const categorias = await api('/api/categorias');
const id = randomUUID().slice(0, 8);
let producto;

await conCaida('sales', async () => {
  assert.equal((await api('/health/ready')).status, 503);
  const catalogo = await api('/api/productos');
  assert.equal(catalogo.status, 200);
  assert.equal(catalogo.headers.get('X-Stock-Disponible'), 'false');
  assert.ok(catalogo.data.some((p) => p.variantes.some((v) => v.stock === null)));
  assert.ok([502, 504].includes((await api('/api/pedidos', { token })).status));

  const creado = await api('/api/productos', {
    method: 'POST', token,
    body: { categoria_id: categorias.data[0].id, nombre: 'Recuperación ' + id, precio: 20,
      variantes: [{ talla: 'M', color: 'Azul', stock: 6 }] }
  });
  assert.equal(creado.status, 202);
  producto = creado.data.producto;
  assert.equal((await api('/api/productos/' + producto.id)).status, 404);
  docker('stop', nombre('catalog'));
  await arrancar('catalog');
  assert.equal((await api('/api/productos/' + producto.id)).status, 404);
});

const recuperado = await hasta(async () => {
  const inv = await api('/api/inventario/producto/' + producto.id);
  return inv.status === 200 && inv.data?.[0]?.stock === 6 ? inv : null;
});
assert.equal(recuperado.data.length, 1);
assert.equal((await api('/api/productos/' + producto.id)).status, 200);
console.log('Sales detenido: catálogo degradado, alta durable y recuperación tras reiniciar Catalog');

await conCaida('catalog', async () => {
  assert.equal((await api('/health/ready')).status, 503);
  assert.equal((await api('/api/pedidos', { token })).status, 200);
  const compra = await api('/api/pagos/checkout', {
    method: 'POST', token, headers: { 'Idempotency-Key': randomUUID() },
    body: { items: [{ variante_id: recuperado.data[0].variante_id, cantidad: 1 }],
      entrega: { lat: -0.19, lng: -78.47, direccion: 'Calle de prueba 123', telefono: '0990000000', tipo_envio: 'hoy' }, tarjeta: { numero: '4242424242424242', titular: 'Prueba', vencimiento: '12/30', cvv: '123' } }
  });
  assert.ok([502, 504].includes(compra.status), String(compra.status));
});
assert.equal((await api('/api/inventario/producto/' + producto.id)).data[0].stock, 6);
console.log('Catalog detenido: pedidos disponibles y checkout falla sin descontar stock');

await conCaida('auth', async () => {
  assert.equal((await api('/health/ready')).status, 503);
  assert.equal((await api('/api/productos')).status, 200);
  assert.equal((await api('/api/inventario/producto/' + producto.id)).status, 200);
  assert.equal((await api('/api/pedidos', { token })).status, 503);
});
console.log('Auth detenido: catálogo e inventario públicos disponibles, sesión privada falla de forma segura');

await conCaida('observability', async () => {
  assert.equal((await api('/health/ready')).status, 200);
  assert.equal((await api('/api/productos')).status, 200);
  assert.ok([502, 504].includes((await consola('/api/logs', { token })).status));
});
await hasta(async () => (await consola('/api/logs', { token })).status === 200);
console.log('Observability detenido: la tienda sigue disponible y la consola de logs se recupera al reiniciar');
