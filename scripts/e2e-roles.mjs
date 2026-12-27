// Prueba de punta a punta de roles y usuarios contra una tienda de PRUEBA ya levantada (crea cuentas y productos).
//   $env:E2E_API='http://localhost:3000/api'; $env:ADMIN_CORREO='admin@tienda.test'; $env:ADMIN_PASSWORD='<la del admin de prueba>'
//   node scripts/e2e-roles.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const API = process.env.E2E_API || 'http://localhost:3000/api';
const { ADMIN_CORREO, ADMIN_PASSWORD } = process.env;
if (!ADMIN_CORREO || !ADMIN_PASSWORD) throw new Error('Define ADMIN_CORREO y ADMIN_PASSWORD del administrador de prueba');
const CLAVE = 'Clave12345';
const sufijo = randomUUID().slice(0, 8);

async function llamar(ruta, { method = 'GET', token, body, headers } = {}) {
    const r = await fetch(API + ruta, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }), ...headers },
        ...(body && { body: JSON.stringify(body) })
    });
    return { status: r.status, body: await r.json().catch(() => null) };
}
const login = async (correo, password = CLAVE) => llamar('/auth/login', { method: 'POST', body: { correo, password } });
const paso = (texto) => console.log('ok  ' + texto);
const esperar = async (codigo, peticion, texto) => {
    const r = await peticion;
    assert.equal(r.status, codigo, `${texto}: ${JSON.stringify(r.body)}`);
    return r.body;
};

const admin = await esperar(200, login(ADMIN_CORREO, ADMIN_PASSWORD), 'login admin');
assert.ok(admin.permisos.includes('usuarios:gestionar'));

const cuentas = {};
for (const [clave, rol] of [['cliente', 'cliente'], ['otro', 'cliente'], ['administrador', 'administrador']]) {
    const correo = `${clave}.${sufijo}@tienda.test`;
    const { usuario } = await esperar(201, llamar('/usuarios', { method: 'POST', token: admin.token, body: { nombre: clave, correo, password: CLAVE, rol } }), 'crear ' + clave);
    cuentas[clave] = { ...(await esperar(200, login(correo), 'login ' + clave)), correo, id: usuario.id };
    assert.equal(cuentas[clave].usuario.rol, rol);
}
const { cliente, otro, administrador: admin2 } = cuentas;
paso('El administrador crea cuentas de los dos roles y todas inician sesión');

const roles = await esperar(200, llamar('/usuarios/roles', { token: admin.token }), 'roles');
assert.deepEqual(roles.map((r) => r.nombre).sort(), ['administrador', 'cliente']);
for (const rol of ['vendedor', 'bodeguero']) {
    await esperar(400, llamar('/usuarios', { method: 'POST', token: admin.token, body: { nombre: 'X', correo: `x.${sufijo}@tienda.test`, password: CLAVE, rol } }), 'rol retirado');
}
const busqueda = await esperar(200, llamar(`/usuarios?buscar=${sufijo}&limite=2`, { token: admin.token }), 'buscar');
assert.deepEqual([busqueda.total, busqueda.usuarios.length], [3, 2]);
assert.ok(!JSON.stringify(busqueda).includes('password'));
assert.equal((await esperar(200, llamar('/usuarios?buscar=%25', { token: admin.token }), 'comodín')).total, 0);
paso('Listado con búsqueda, paginación y sin datos sensibles');

await esperar(401, llamar('/usuarios'), 'sin sesión');
for (const c of [cliente, otro]) {
    await esperar(403, llamar('/usuarios', { token: c.token }), 'usuarios');
    await esperar(403, llamar('/productos/administracion', { token: c.token }), 'catálogo');
    await esperar(403, llamar('/categorias', { method: 'POST', token: c.token, body: { nombre: 'X' } }), 'categorías');
}
paso('Usuarios y catálogo: solo el administrador (403 para los demás)');

const categorias = await esperar(200, llamar('/categorias'), 'categorías');
const alta = await llamar('/productos', { method: 'POST', token: admin.token, body: {
    nombre: 'Prueba roles ' + sufijo, precio: '10.00', categoria_id: categorias[0].id, descripcion: '', publico: 'unisex',
    variantes: [{ talla: 'M', color: 'Negro', stock: 10 }]
} });
assert.equal(alta.status, 201, JSON.stringify(alta.body));
const productoId = alta.body.producto?.id ?? alta.body.id;
const [{ variante_id: varianteId }] = await esperar(200, llamar('/inventario/producto/' + productoId), 'inventario');
const ajustar = (token) => llamar('/inventario/variante/' + varianteId, { method: 'PATCH', token, body: { stock: 12 } });
await esperar(403, ajustar(cliente.token), 'ajuste cliente');
await esperar(200, ajustar(admin.token), 'ajuste administrador');
paso('Inventario: solo ajusta el administrador');

// Exprés para poder despacharlo hoy: solo se puede pedir de 09:00 a 15:00, lunes a sábado.
const { horario } = await esperar(200, llamar('/pedidos/datos-entrega', { token: cliente.token }), 'datos de entrega');
if (!horario.expres.disponible) throw new Error('Fuera del horario exprés: esta prueba necesita ENTREGAS_SIN_HORARIO=true en el servicio sales.');
const comprar = async (token) => (await esperar(201, llamar('/pagos/checkout', {
    method: 'POST', token, headers: { 'Idempotency-Key': randomUUID() },
    body: { items: [{ variante_id: varianteId, cantidad: 1 }], entrega: { lat: -0.19, lng: -78.47, direccion: 'Calle de prueba 123', telefono: '0990000000', tipo_envio: 'expres' }, tarjeta: { numero: '4242424242424242', titular: 'Prueba', vencimiento: '12/30', cvv: '123' } }
}), 'compra')).pedido.id;
const estado = (id, token, nuevo) => llamar(`/pedidos/${id}/estado`, { method: 'PATCH', token, body: { estado: nuevo } });

const pedido = await comprar(cliente.token);
await esperar(403, estado(pedido, cliente.token, 'preparando'), 'cliente prepara');
await esperar(409, estado(pedido, cliente.token, 'entregado'), 'recibido sin enviar');
await esperar(200, estado(pedido, admin.token, 'preparando'), 'administrador prepara');
await esperar(409, estado(pedido, cliente.token, 'cancelado'), 'cancelar en preparación');
await esperar(403, estado(pedido, cliente.token, 'enviado'), 'cliente envía');
await esperar(409, estado(pedido, admin.token, 'enviado'), 'enviar sin repartidor');
await esperar(403, llamar('/repartos', { token: cliente.token }), 'cliente ve repartos');
const repartos = await esperar(200, llamar('/repartos', { token: admin.token }), 'repartos');
const libre = repartos.repartidores.find((r) => r.activo && r.estado === 'en_tienda');
// Los repartidores solo salen de 08:00 a 16:00 (lunes a sábado). Fuera de esa hora, el despacho debe negarse.
if (repartos.horario && !repartos.horario.en_jornada) {
  await esperar(409, llamar('/repartos', { method: 'POST', token: admin.token, body: { repartidor_id: libre.id, pedidos: [pedido] } }), 'despachar fuera de horario');
  throw new Error('Fuera del horario de reparto: el resto de esta prueba necesita ENTREGAS_SIN_HORARIO=true en el servicio sales.');
}
assert.ok(libre && repartos.por_despachar.some((p) => String(p.id) === String(pedido)));
const despachar = (pedidos, token = admin.token) => llamar('/repartos', { method: 'POST', token, body: { repartidor_id: libre.id, pedidos } });
await esperar(403, despachar([pedido], cliente.token), 'cliente despacha');
assert.ok(repartos.por_despachar.find((p) => String(p.id) === String(pedido)).prendas.length === 1);
const [salio, repetido] = (await Promise.all([despachar([pedido]), despachar([pedido])])).toSorted((a, b) => a.status - b.status);
assert.deepEqual([salio.status, repetido.status], [201, 409], 'dos despachos simultáneos: solo sale uno');
assert.match((await esperar(200, llamar('/avisos', { token: cliente.token }), 'avisos')).avisos[0].mensaje, /^Va en camino: .+ Llega en unos/);
await esperar(409, estado(pedido, cliente.token, 'entregado'), 'confirmar antes de que llegue');
await esperar(403, estado(pedido, otro.token, 'entregado'), 'otro cliente confirma');
await esperar(200, estado(pedido, admin.token, 'entregado'), 'administrador marca la entrega');
assert.equal((await llamar('/repartos', { token: admin.token })).body.repartidores.find((r) => r.id === libre.id).estado, 'regresando');
await esperar(409, estado(pedido, cliente.token, 'entregado'), 'confirmar dos veces');
const segundo = await comprar(cliente.token);
await esperar(403, estado(segundo, otro.token, 'cancelado'), 'otro cliente cancela');
await esperar(200, estado(segundo, cliente.token, 'cancelado'), 'cliente cancela el suyo');
paso('Pedidos: el administrador prepara y despacha con un repartidor, que luego regresa; el cliente cancela si está pendiente');

const propio = await comprar(admin.token);
const mios = await esperar(200, llamar('/pedidos?alcance=propios', { token: admin.token }), 'propios');
assert.ok(mios.some((p) => String(p.id) === String(propio)) && !mios.some((p) => String(p.id) === String(pedido)));
assert.ok((await esperar(200, llamar('/pedidos', { token: admin.token }), 'todos')).length > mios.length);
assert.equal((await esperar(200, llamar('/pedidos', { token: cliente.token }), 'del cliente')).length, 2);
await esperar(200, estado(propio, admin.token, 'cancelado'), 'cancela el suyo');
const pagosDe = async (token) => esperar(200, llamar('/pagos', { token }), 'pagos');
assert.equal((await pagosDe(cliente.token)).length, 2);
assert.equal((await pagosDe(otro.token)).length, 0);
paso('Cada cliente ve solo sus pedidos y pagos; el administrador ve todos y también puede comprar');

const rol = (id, token, nuevo) => llamar(`/usuarios/${id}/rol`, { method: 'PATCH', token, body: { rol: nuevo } });
const cuenta = (id, token, activo) => llamar(`/usuarios/${id}/estado`, { method: 'PATCH', token, body: { activo } });
await esperar(409, rol(admin.usuario.id, admin.token, 'cliente'), 'propio rol');
await esperar(409, cuenta(admin.usuario.id, admin.token, false), 'propia cuenta');
await esperar(400, rol(otro.id, admin.token, 'jefe'), 'rol inexistente');
await esperar(200, rol(otro.id, admin.token, 'administrador'), 'ascender');
await esperar(401, llamar('/pedidos', { token: otro.token }), 'token con rol anterior');
await esperar(200, rol(otro.id, admin.token, 'cliente'), 'volver a cliente');
await esperar(200, cuenta(cliente.id, admin.token, false), 'desactivar');
await esperar(401, llamar('/pedidos', { token: cliente.token }), 'token de cuenta desactivada');
await esperar(403, login(cliente.correo), 'login desactivado');
await esperar(200, cuenta(cliente.id, admin.token, true), 'reactivar');
await esperar(200, login(cliente.correo), 'login reactivado');
paso('Cambiar rol o desactivar invalida la sesión anterior de inmediato');

// Dos administradores se degradan a la vez: las transacciones se ordenan y queda al menos uno.
const cruce = await Promise.all([rol(admin2.id, admin.token, 'cliente'), rol(admin.usuario.id, admin2.token, 'cliente')]);
const activos = async (token) => (await esperar(200, llamar('/usuarios?rol=administrador&activo=true', { token }), 'administradores')).total;
const ganador = cruce[0].status === 200 ? admin : admin2;
assert.ok(cruce.filter((r) => r.status === 200).length >= 1, JSON.stringify(cruce));
assert.ok(await activos(ganador.token) >= 1);
if (cruce[1].status === 200) await esperar(200, rol(admin.usuario.id, admin2.token, 'administrador'), 'restaurar admin');
else await esperar(401, llamar('/usuarios', { token: admin2.token }), 'admin degradado');
paso(`Degradación cruzada de administradores: ${cruce.map((r) => r.status).join(' y ')}; la tienda conserva un administrador`);
console.log('Todo correcto');
