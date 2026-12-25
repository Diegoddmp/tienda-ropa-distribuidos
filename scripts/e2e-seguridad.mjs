// Prueba de punta a punta contra el sistema levantado (Gateway en http://localhost:3000).
// Usa SOLO una base de desarrollo con datos ficticios: crea un producto, usuarios y pedidos.
//   node scripts/e2e-seguridad.mjs
// Requiere un administrador creado con services/auth/scripts/crear-admin.cjs:
//   E2E_ADMIN_CORREO y E2E_ADMIN_PASSWORD (por defecto admin@tienda.test / Admin12345).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const API = process.env.E2E_API || 'http://localhost:3000/api';
const sufijo = Date.now();
let pasos = 0;

async function llamar(ruta, { method = 'GET', token, body, headers } = {}) {
    const response = await fetch(API + ruta, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...headers,
            ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
    });
    const texto = await response.text();
    return { status: response.status, body: texto ? JSON.parse(texto) : null };
}

function paso(descripcion) {
    pasos++;
    console.log(`✔ ${pasos}. ${descripcion}`);
}

const admin = await llamar('/auth/login', {
    method: 'POST',
    body: {
        correo: process.env.E2E_ADMIN_CORREO || 'admin@tienda.test',
        password: process.env.E2E_ADMIN_PASSWORD || 'Admin12345'
    }
});
assert.equal(admin.status, 200, 'Crea primero el administrador con crear-admin.cjs');
assert.equal(admin.body.usuario.rol, 'administrador');
const tokenAdmin = admin.body.token;
paso('Login de administrador');

const sinToken = await llamar('/productos', { method: 'POST', body: {} });
assert.equal(sinToken.status, 401);
paso('Crear producto sin token → 401');

const nuevoCliente = (nombre) => llamar('/auth/registro', {
    method: 'POST',
    body: { nombre, apellido: 'E2E', correo: `${nombre.toLowerCase()}.${sufijo}@prueba.test`, password: 'Clave12345' }
});
const ana = await nuevoCliente('Ana');
const luis = await nuevoCliente('Luis');
assert.equal(ana.status, 201);
assert.equal(luis.status, 201);
paso('Registro de dos clientes (contraseña con bcrypt)');

const comoCliente = await llamar('/productos', { method: 'POST', token: ana.body.token, body: {} });
assert.equal(comoCliente.status, 403);
paso('Cliente intenta crear producto → 403');

const producto = await llamar('/productos', {
    method: 'POST',
    token: tokenAdmin,
    body: {
        categoria_id: 1,
        nombre: `Camiseta E2E ${sufijo}`,
        precio: 12.5,
        variantes: [{ talla: 'M', color: 'Negro', stock: 5 }]
    }
});
assert.equal(producto.status, 201, JSON.stringify(producto.body));
const inventario = await llamar(`/inventario/producto/${producto.body.producto?.id ?? producto.body.id}`);
const varianteId = inventario.body[0].variante_id;
paso(`Administrador crea producto con stock 5 (variante ${varianteId})`);

const stock = async () => (await llamar(`/inventario/producto/${producto.body.producto?.id ?? producto.body.id}`)).body[0].stock;

const sinSesion = await llamar('/pagos/checkout', { method: 'POST', body: { items: [{ variante_id: varianteId, cantidad: 1 }] } });
assert.equal(sinSesion.status, 401);
paso('Comprar sin iniciar sesión → 401');

function comprar(token, cantidad) {
    return llamar('/pagos/checkout', {
        method: 'POST', token, headers: { 'Idempotency-Key': randomUUID() },
        body: { items: [{ variante_id: varianteId, cantidad }],
            entrega: { lat: -0.19, lng: -78.47, direccion: 'Calle de prueba 123', telefono: '0990000000', tipo_envio: 'hoy' }, tarjeta: { numero: '4242424242424242', titular: 'Cliente de Prueba', vencimiento: '12/30', cvv: '123' } }
    });
}

const compra = await comprar(ana.body.token, 3);
const bloqueado = await llamar('/pedidos', {
    method: 'POST', token: ana.body.token, body: { items: [{ variante_id: varianteId, cantidad: 3 }] }
});
assert.equal(bloqueado.status, 405);
assert.equal(compra.status, 201, JSON.stringify(compra.body));
assert.equal(String(compra.body.pedido.usuario_id), String(ana.body.usuario.id));
assert.equal(await stock(), 2);
const pedidoId = compra.body.pedido.id;
paso(`Ana compra 3 unidades (pedido ${pedidoId}); stock 5 → 2`);

assert.equal((await llamar(`/pedidos/${pedidoId}`, { token: luis.body.token })).status, 403);
assert.equal((await llamar('/pedidos', { token: luis.body.token })).body.length, 0);
assert.equal((await llamar(`/pedidos/${pedidoId}`, { token: ana.body.token })).status, 200);
paso('Luis no puede ver el pedido de Ana (403); Ana sí');

const salto = await llamar(`/pedidos/${pedidoId}/estado`, { method: 'PATCH', token: tokenAdmin, body: { estado: 'entregado' } });
assert.equal(salto.status, 409);
paso('Pasar de pendiente a entregado → 409 (transición no permitida)');

// Dos cancelaciones simultáneas: FOR UPDATE las ordena y solo una devuelve stock.
const [c1, c2] = await Promise.all([
    llamar(`/pedidos/${pedidoId}/estado`, { method: 'PATCH', token: ana.body.token, body: { estado: 'cancelado' } }),
    llamar(`/pedidos/${pedidoId}/estado`, { method: 'PATCH', token: tokenAdmin, body: { estado: 'cancelado' } })
]);
assert.deepEqual([c1.status, c2.status].sort(), [200, 409]);
assert.equal(await stock(), 5);
paso('Dos cancelaciones simultáneas: una 200 y otra 409; el stock vuelve a 5 una sola vez');

// Concurrencia en compras: 4 compras de 2 unidades con stock 5 → solo 2 se confirman.
const compras = await Promise.all([1, 2, 3, 4].map(() => comprar(luis.body.token, 2)));
const estados = compras.map((c) => c.status).sort();
assert.deepEqual(estados, [201, 201, 409, 409]);
assert.equal(await stock(), 1);
paso('4 compras simultáneas de 2 unidades con stock 5 → 2 confirmadas, 2 rechazadas (409); stock 1');

console.log(`\nTodo correcto: ${pasos} comprobaciones.`);
