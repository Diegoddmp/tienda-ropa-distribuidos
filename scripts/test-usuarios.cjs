// Pruebas de la gestión de usuarios de Auth con repositorios en memoria (no usa PostgreSQL).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { UserAdminService } = require('../services/auth/src/services/UserAdminService');
const { DatabaseSessionChecker } = require('../services/auth/src/infrastructure/security/DatabaseSessionChecker');
const { leerFiltros } = require('../services/auth/src/domain/userManagement');

function preparar(usuarios) {
    const auditoria = [];
    const userAdminRepository = {
        crear: async ({ passwordHash, ...datos }) => {
            if (usuarios.some((u) => u.correo === datos.correo)) throw Object.assign(new Error('duplicado'), { code: '23505' });
            const fila = { id: String(usuarios.length + 1), activo: true, password_hash: passwordHash, ...datos };
            usuarios.push(fila);
            return fila;
        },
        bloquearAdministradoresActivos: async () => usuarios.filter((u) => u.rol === 'administrador' && u.activo).length,
        bloquear: async (id) => { const u = usuarios.find((x) => x.id === String(id)); return u ? { ...u } : null; },
        actualizarAcceso: async (id, cambio) => { Object.assign(usuarios.find((u) => u.id === String(id)), cambio); }
    };
    const servicio = new UserAdminService({
        userAdminRepository,
        auditRepository: { registrar: async (evento) => { auditoria.push(evento); } },
        passwordHasher: { hash: async (p) => 'hash:' + p },
        transactions: { run: (_nombre, fn) => fn({}) },
        logger: { info() {} }
    });
    return { servicio, usuarios, auditoria };
}
const cuenta = (id, rol, activo = true) => ({ id: String(id), nombre: 'U' + id, apellido: '', correo: `u${id}@test.com`, rol, activo });

test('crear: valida los datos y el rol, no devuelve la contraseña y deja auditoría', async () => {
    const { servicio, auditoria } = preparar([cuenta(1, 'administrador')]);
    const body = { nombre: 'Vero', correo: 'Vero@Test.com', password: 'clave1234', rol: 'cliente' };
    const creado = await servicio.crear({ body, actorId: 1 });
    assert.equal(creado.rol, 'cliente');
    assert.equal(creado.correo, 'vero@test.com');
    assert.ok(!JSON.stringify(creado).includes('hash:'));
    assert.deepEqual(auditoria, [{ actorId: 1, accion: 'usuario_creado', usuarioId: '2', detalles: { rol: 'cliente' } }]);

    await assert.rejects(servicio.crear({ body, actorId: 1 }), { status: 409 });
    await assert.rejects(servicio.crear({ body: { ...body, rol: 'jefe' }, actorId: 1 }), { status: 400 });
    await assert.rejects(servicio.crear({ body: { ...body, rol: undefined }, actorId: 1 }), { status: 400 });
    await assert.rejects(servicio.crear({ body: { ...body, password: 'corta' }, actorId: 1 }), { status: 400 });
});

test('cambiar rol y estado: aplica, audita y no registra cambios sin efecto', async () => {
    const { servicio, auditoria } = preparar([cuenta(1, 'administrador'), cuenta(2, 'cliente')]);
    assert.equal((await servicio.cambiarRol({ id: '2', rol: 'administrador', actorId: 1 })).rol, 'administrador');
    assert.equal((await servicio.cambiarEstado({ id: '2', activo: false, actorId: 1 })).activo, false);
    await servicio.cambiarEstado({ id: '2', activo: false, actorId: 1 });
    assert.deepEqual(auditoria.map((a) => a.detalles), [{ anterior: 'cliente', nuevo: 'administrador' }, { activo: false }]);
    await assert.rejects(servicio.cambiarRol({ id: '99', rol: 'cliente', actorId: 1 }), { status: 404 });
    assert.throws(() => servicio.cambiarRol({ id: '2', rol: 'jefe', actorId: 1 }), { status: 400 });
    assert.throws(() => servicio.cambiarEstado({ id: '2', activo: 'no', actorId: 1 }), { status: 400 });
});

test('nadie cambia su propia cuenta ni deja la tienda sin administrador activo', async () => {
    const { servicio, usuarios } = preparar([cuenta(1, 'administrador'), cuenta(2, 'administrador', false)]);
    await assert.rejects(servicio.cambiarRol({ id: '1', rol: 'cliente', actorId: 1 }), { status: 409 });
    await assert.rejects(servicio.cambiarEstado({ id: '1', activo: false, actorId: 1 }), { status: 409 });
    // Otro actor (por ejemplo, un administrador degradado en paralelo) tampoco puede quitar al último.
    await assert.rejects(servicio.cambiarRol({ id: '1', rol: 'cliente', actorId: 3 }), { status: 409 });
    await assert.rejects(servicio.cambiarEstado({ id: '1', activo: false, actorId: 3 }), { status: 409 });
    assert.equal(usuarios[0].rol, 'administrador');
    await servicio.cambiarEstado({ id: '2', activo: true, actorId: 1 });
    assert.equal((await servicio.cambiarRol({ id: '1', rol: 'cliente', actorId: 2 })).rol, 'cliente');
});

test('la sesión administrativa se rechaza si el rol del token ya no es el vigente', async () => {
    const verificador = new DatabaseSessionChecker({ sessionService: { usuarioActual: async () => ({ id: 1, rol: 'cliente' }) } });
    await assert.rejects(verificador.comprobar('t', { id: 1, rol: 'administrador' }), { status: 401 });
    await verificador.comprobar('t', { id: 1, rol: 'cliente' });
});

test('los filtros del listado se validan', () => {
    assert.deepEqual(leerFiltros({}), { buscar: null, rol: null, activo: null, pagina: 1, limite: 20 });
    assert.deepEqual(leerFiltros({ buscar: ' ana ', rol: 'cliente', activo: 'false', pagina: '2', limite: '5' }),
        { buscar: 'ana', rol: 'cliente', activo: false, pagina: 2, limite: 5 });
    for (const malo of [{ limite: '101' }, { pagina: '0' }, { pagina: '1.5' }, { rol: 'jefe' }, { activo: 'si' }, { buscar: ['a', 'b'] }]) {
        assert.throws(() => leerFiltros(malo), { status: 400 }, JSON.stringify(malo));
    }
});
