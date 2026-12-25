// Pruebas de roles y permisos: matriz compartida, middleware y reglas de pedidos (sin base de datos).
const { test } = require('node:test');
const assert = require('node:assert/strict');
require('./test-tokens.cjs');
const { firmarToken } = require('../services/auth/src/infrastructure/security/JwtTokenSigner');
const { ROLES, PERMISOS, permisosDeRol, tienePermiso, verificarToken, createAuthMiddleware } = require('../packages/shared');
const { OrderService } = require('../services/sales/src/services/OrderService');

const P = PERMISOS;
const ESPERADO = {
    administrador: Object.values(P),
    cliente: []
};

test('cada rol tiene exactamente los permisos acordados', () => {
    assert.deepEqual(Object.values(ROLES).sort(), Object.keys(ESPERADO).sort());
    for (const [rol, permisos] of Object.entries(ESPERADO)) {
        assert.deepEqual(permisosDeRol(rol).sort(), [...permisos].sort(), rol);
    }
});

test('un rol desconocido o heredado de Object no tiene permisos ni token válido', () => {
    for (const rol of ['otro', 'vendedor', 'bodeguero', 'constructor', '__proto__', undefined, null]) {
        assert.deepEqual(permisosDeRol(rol), []);
        assert.equal(tienePermiso({ rol }, P.PANEL_ACCEDER), false);
    }
    assert.equal(tienePermiso({ rol: 'administrador' }, undefined), false);
    assert.throws(() => verificarToken(firmarToken({ id: 1, rol: 'constructor', nombre: 'X' })), { status: 401 });
    for (const rol of Object.values(ROLES)) assert.equal(verificarToken(firmarToken({ id: 1, rol, nombre: 'X' })).rol, rol);
});

test('requerirPermiso: 401 sin sesión, 403 sin permiso y paso libre con permiso', () => {
    const { requerirPermiso } = createAuthMiddleware({ sessionChecker: { comprobar: async () => {} } });
    const probar = (usuario) => {
        let resultado;
        requerirPermiso(P.INVENTARIO_AJUSTAR)({ usuario }, {}, (error) => { resultado = error?.status ?? 'ok'; });
        return resultado;
    };
    assert.equal(probar(undefined), 401);
    assert.equal(probar({ rol: 'cliente' }), 403);
    assert.equal(probar({ rol: 'administrador' }), 'ok');
});

function crearServicio(estado, consultas = []) {
    return new OrderService({
        orderRepository: {
            listar: async (filtro) => { consultas.push(filtro); return []; },
            bloquear: async () => ({ id: '7', usuario_id: '50', estado }),
            cambiarEstado: async (id, nuevo) => ({ id, usuario_id: '50', estado: nuevo }),
            registrarHistorial: async () => {},
            cantidadesPorVariante: async () => [],
            estadoDePago: async () => ({})
        },
        deliveryRepository: { buscar: async () => null },
        dispatchService: { alEntregar: async () => ({ avisos: [], afectados: [] }) },
        inventoryRepository: { bloquearStock: async () => new Map() },
        noticeRepository: { crearVarios: async (avisos) => avisos },
        paymentRepository: { reembolsarDePedido: async () => null },
        transactions: { run: (_nombre, fn) => fn({}) },
        notifier: { estadoPedidoActualizado() {}, avisosCreados() {}, repartosActualizados() {}, inventarioActualizado() {} },
        logger: { info() {} }
    });
}

test('cambios de estado de un pedido ajeno según el rol', async () => {
    const casos = [
        // desde, hacia, roles que pueden
        ['pendiente', 'preparando', ['administrador']],
        ['enviado', 'entregado', ['administrador']],
        ['pendiente', 'cancelado', ['administrador']],
        ['preparando', 'cancelado', ['administrador']]
    ];
    for (const [desde, estado, permitidos] of casos) {
        for (const rol of Object.values(ROLES)) {
            const cambio = crearServicio(desde).cambiarEstado({ id: '7', estado, usuario: { id: 1, rol } });
            if (permitidos.includes(rol)) assert.equal((await cambio).pedido.estado, estado, `${rol}: ${desde} -> ${estado}`);
            else await assert.rejects(cambio, { status: 403 }, `${rol}: ${desde} -> ${estado}`);
        }
    }
});

test('todos pueden cancelar su propio pedido pendiente; sin permiso, no uno en preparación', async () => {
    for (const rol of Object.values(ROLES)) {
        const usuario = { id: 50, rol };
        assert.equal((await crearServicio('pendiente').cambiarEstado({ id: '7', estado: 'cancelado', usuario })).pedido.estado, 'cancelado');
    }
    await assert.rejects(crearServicio('preparando').cambiarEstado({ id: '7', estado: 'cancelado', usuario: { id: 50, rol: 'cliente' } }), { status: 409 });
});

test('el cliente confirma la entrega de su pedido solo si ya fue enviado, y no despacha el suyo', async () => {
    const usuario = { id: 50, rol: 'cliente' };
    const pasar = (desde, estado) => crearServicio(desde).cambiarEstado({ id: '7', estado, usuario });
    assert.equal((await pasar('enviado', 'entregado')).pedido.estado, 'entregado');
    for (const desde of ['pendiente', 'preparando', 'entregado', 'cancelado']) await assert.rejects(pasar(desde, 'entregado'), { status: 409 }, desde);
    await assert.rejects(pasar('pendiente', 'preparando'), { status: 403 });
    await assert.rejects(pasar('preparando', 'enviado'), { status: 403 });
});

test('listar: el administrador ve todos, el cliente los suyos y «Mis pedidos» solo los propios', async () => {
    const consultas = [];
    const servicio = crearServicio('pendiente', consultas);
    await servicio.listar({ id: 5, rol: 'administrador' });
    await servicio.listar({ id: 5, rol: 'cliente' });
    await servicio.listar({ id: 5, rol: 'administrador' }, { soloPropios: true });
    assert.deepEqual(consultas.map((c) => c.usuarioId), [null, 5, 5]);
});
