import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { io } from '../client/node_modules/socket.io-client/build/esm/index.js';

// Usa una instancia aparte con datos de scripts/cargar-datos-prueba.ps1.
const apiUrl = new URL(process.env.API_URL ?? 'http://localhost:3100');
if (!['localhost', '127.0.0.1'].includes(apiUrl.hostname) || apiUrl.port === '3000') {
  throw new Error('Indica el puerto alternativo del Gateway de pruebas en API_URL');
}

async function api(ruta, { method = 'GET', body, token, headers = {} } = {}) {
  const response = await fetch(new URL(ruta, apiUrl), {
    method, signal: AbortSignal.timeout(7000),
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}

async function login(correo, password) {
  const r = await api('/api/auth/login', { method: 'POST', body: { correo, password } });
  assert.equal(r.status, 200);
  return r.data.token;
}

const sockets = [];
const evento = (emisor, nombre, timeout = 7000) => once(emisor, nombre, { signal: AbortSignal.timeout(timeout) });
function crearSocket(token, transports) {
  const socket = io(apiUrl.origin, { forceNew: true, autoConnect: false, auth: { token }, transports, reconnectionDelay: 100 });
  sockets.push(socket);
  return socket;
}
async function conectar(socket) {
  const conectado = evento(socket, 'connect');
  socket.connect();
  await conectado;
  return socket;
}

try {
  const adminToken = await login(process.env.ADMIN_CORREO, process.env.ADMIN_PASSWORD);
  const clienteToken = await login('ana@tienda.test', 'Prueba123!');
  const ajenoToken = await login('luis@tienda.test', 'Prueba123!');
  const [admin, cliente, ajeno, anonimo] = await Promise.all([
    conectar(crearSocket(adminToken, ['polling'])), conectar(crearSocket(clienteToken, ['websocket'])),
    conectar(crearSocket(ajenoToken, ['websocket'])), conectar(crearSocket(undefined, ['polling', 'websocket']))
  ]);
  assert.equal(admin.io.engine.transport.name, 'polling');
  assert.equal(cliente.io.engine.transport.name, 'websocket');
  if (anonimo.io.engine.transport.name !== 'websocket') await evento(anonimo.io.engine, 'upgrade');
  const antes = cliente.id;
  const reconectado = evento(cliente, 'connect');
  cliente.io.engine.close();
  await reconectado;
  assert.notEqual(cliente.id, antes);

  let ajenos = 0;
  for (const socket of [ajeno, anonimo]) {
    socket.on('order:new', () => ajenos++);
    socket.on('order:status', () => ajenos++);
  }
  const notificaciones = [evento(admin, 'order:new'), evento(cliente, 'order:new'),
    evento(ajeno, 'inventory:update'), evento(anonimo, 'inventory:update')];
  const productos = await api('/api/productos');
  const variante = productos.data.flatMap((p) => p.variantes).find((v) => v.stock > 0);
  const pago = await api('/api/pagos/checkout', {
    method: 'POST', token: clienteToken, headers: { 'Idempotency-Key': randomUUID() },
    body: { items: [{ variante_id: variante.id, cantidad: 1 }],
      entrega: { lat: -0.19, lng: -78.47, direccion: 'Calle de prueba 123', telefono: '0990000000', tipo_envio: 'hoy' }, tarjeta: { numero: '4242424242424242', titular: 'Cliente Prueba', vencimiento: '12/30', cvv: '123' } }
  });
  assert.equal(pago.status, 201);
  const registros = await Promise.all(notificaciones);
  assert.ok(registros.slice(0, 2).every(([e]) => e.pedido.id === pago.data.pedido.id));
  const estados = [evento(admin, 'order:status'), evento(cliente, 'order:status'), evento(anonimo, 'inventory:update')];
  const cancelacion = await api('/api/pedidos/' + pago.data.pedido.id + '/estado', {
    method: 'PATCH', token: clienteToken, body: { estado: 'cancelado' }
  });
  assert.equal(cancelacion.status, 200);
  assert.ok((await Promise.all(estados)).slice(0, 2).every(([e]) => e.estado === 'cancelado'));

  const invalido = crearSocket('invalido', ['websocket']);
  const rechazo = evento(invalido, 'connect_error');
  invalido.connect();
  assert.equal((await rechazo)[0].data.status, 401);
  assert.equal((await api('/api/auth/logout', { method: 'POST', token: clienteToken })).status, 204);
  const desconectado = evento(cliente, 'disconnect', 20_000);
  assert.equal((await desconectado)[0], 'io server disconnect');
  await sleep(100);
  assert.equal(ajenos, 0);
  console.log('Socket.IO: polling, upgrade, reconexión, salas, eventos y desconexión por revocación aprobados');
} finally {
  for (const socket of sockets) socket.disconnect();
}
