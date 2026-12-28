// Pruebas del servicio Auth con una base simulada en memoria (no usa PostgreSQL).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { tokens } = require('./test-tokens.cjs');
const { assertHttpError } = require('./assert-http-error.cjs');
const { createAuthServer } = require('../services/auth/server');
const { verificarToken } = require('../packages/shared');

function crearPoolUsuarios() {
    const roles = { 1: 'cliente', 2: 'administrador' };
    const usuarios = [];
    const revocadas = new Set();
    const conRol = (u) => u && { ...u, rol: roles[u.rol_id] };
    return {
        usuarios,
        async query(sql, params = []) {
            const text = (typeof sql === 'string' ? sql : sql.text).replace(/\s+/g, ' ').trim();
            if (text.startsWith('DELETE FROM sesiones_revocadas')) return { rowCount: 0 };
            if (text.startsWith('INSERT INTO sesiones_revocadas')) { revocadas.add(params[0]); return { rowCount: 1 }; }
            if (text.startsWith('SELECT 1 FROM sesiones_revocadas')) return { rowCount: Number(revocadas.has(params[0])) };
            if (text === 'SELECT NOW()') return { rows: [{}], rowCount: 1 };
            if (text.startsWith('INSERT INTO usuarios')) {
                const [nombre, apellido, correo, password_hash, rol] = params;
                if (usuarios.some((u) => u.correo.toLowerCase() === correo.toLowerCase())) {
                    throw Object.assign(new Error('duplicado'), { code: '23505' });
                }
                const rol_id = Number(Object.keys(roles).find((id) => roles[id] === rol));
                const fila = { id: String(usuarios.length + 10), rol_id, nombre, apellido, correo, password_hash, activo: true };
                usuarios.push(fila);
                return { rows: [fila], rowCount: 1 };
            }
            if (text.includes('WHERE LOWER(u.correo) = LOWER($1)')) {
                const fila = usuarios.find((u) => u.correo.toLowerCase() === params[0].toLowerCase());
                return { rows: fila ? [conRol(fila)] : [], rowCount: fila ? 1 : 0 };
            }
            if (text.includes('WHERE u.id = $1')) {
                const fila = usuarios.find((u) => Number(u.id) === Number(params[0]));
                return { rows: fila ? [conRol(fila)] : [], rowCount: fila ? 1 : 0 };
            }
            throw new Error('Consulta no contemplada: ' + text);
        }
    };
}

test('Auth: registro, login, Google y /me', { timeout: 20000 }, async (t) => {
    const pool = crearPoolUsuarios();
    const googlePayloads = {
        'google-ok': { email: 'Ana.Google@Example.com', email_verified: true, given_name: 'Ana', family_name: 'Google' },
        'google-sin-verificar': { email: 'x@example.com', email_verified: false }
    };
    const server = createAuthServer(pool, {
        verificarGoogle: async (credential) => {
            if (!googlePayloads[credential]) {
                // La misma copia de @tienda/shared que carga Auth: en Windows, «d:» y «D:» serían dos módulos distintos.
                const { AppError } = require(require.resolve('@tienda/shared', { paths: [require('node:path').join(__dirname, '../services/auth')] }));
                throw new AppError(401, 'No se pudo verificar la cuenta de Google');
            }
            return googlePayloads[credential];
        }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const url = 'http://127.0.0.1:' + server.address().port + '/api/auth';
    const post = (ruta, body) => fetch(url + ruta, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });

    await t.test('registro valida datos, guarda hash bcrypt y devuelve un JWT de cliente', async () => {
        await assertHttpError(await post('/registro', { nombre: '', correo: 'a@b.com', password: 'clave1234' }), 400);
        await assertHttpError(await post('/registro', { nombre: 'Ana', correo: 'no-es-correo', password: 'clave1234' }), 400);
        await assertHttpError(await post('/registro', { nombre: 'Ana', correo: 'ana@test.com', password: 'corta1' }), 400);
        await assertHttpError(await post('/registro', { nombre: 'Ana', correo: 'ana@test.com', password: 'sinnumeros' }), 400);

        const response = await post('/registro', { nombre: ' Ana ', apellido: 'Pérez', correo: 'Ana@Test.com', password: 'clave1234' });
        assert.equal(response.status, 201);
        const body = await response.json();
        assert.deepEqual(body.usuario, { id: 10, nombre: 'Ana', apellido: 'Pérez', correo: 'ana@test.com', rol: 'cliente' });
        assert.ok(!('password_hash' in body.usuario));
        const { id, rol, nombre, jti, exp } = verificarToken(body.token);
        assert.deepEqual({ id, rol, nombre }, { id: 10, rol: 'cliente', nombre: 'Ana' });
        assert.ok(jti && Number.isSafeInteger(exp));
        assert.match(pool.usuarios[0].password_hash, /^\$2[aby]\$10\$/);
        assert.notEqual(pool.usuarios[0].password_hash, 'clave1234');

        const duplicado = await assertHttpError(await post('/registro', { nombre: 'Ana', correo: 'ANA@test.com', password: 'clave1234' }), 409);
        assert.equal(duplicado.message, 'El correo ya está registrado');
    });

    await t.test('login acepta la contraseña correcta y responde igual ante correo o clave incorrectos', async () => {
        const ok = await post('/login', { correo: 'ana@TEST.com', password: 'clave1234' });
        assert.equal(ok.status, 200);
        assert.equal(verificarToken((await ok.json()).token).id, 10);

        const malaClave = await assertHttpError(await post('/login', { correo: 'ana@test.com', password: 'otra1234' }), 401);
        const sinCuenta = await assertHttpError(await post('/login', { correo: 'nadie@test.com', password: 'otra1234' }), 401);
        assert.equal(malaClave.message, sinCuenta.message, 'no revela si el correo existe');
        await assertHttpError(await post('/login', { correo: 'ana@test.com' }), 400);

        pool.usuarios[0].activo = false;
        await assertHttpError(await post('/login', { correo: 'ana@test.com', password: 'clave1234' }), 403);
        pool.usuarios[0].activo = true;
    });

    await t.test('Google crea la cuenta la primera vez y luego reutiliza la misma', async () => {
        await assertHttpError(await post('/google', {}), 400);
        await assertHttpError(await post('/google', { credential: 'falsa' }), 401);
        await assertHttpError(await post('/google', { credential: 'google-sin-verificar' }), 401);

        const primera = await post('/google', { credential: 'google-ok' });
        assert.equal(primera.status, 201);
        const { usuario } = await primera.json();
        assert.deepEqual(usuario, { id: 11, nombre: 'Ana', apellido: 'Google', correo: 'ana.google@example.com', rol: 'cliente' });

        const segunda = await post('/google', { credential: 'google-ok' });
        assert.equal(segunda.status, 200);
        assert.equal((await segunda.json()).usuario.id, 11);
        assert.equal(pool.usuarios.length, 2);

        // La cuenta de Google no tiene contraseña local: el login con contraseña se rechaza.
        await assertHttpError(await post('/login', { correo: 'ana.google@example.com', password: 'google-oauth' }), 401);
    });

    await t.test('/me exige token válido y devuelve el usuario sin datos sensibles', async () => {
        await assertHttpError(await fetch(url + '/me'), 401);
        await assertHttpError(await fetch(url + '/me', { headers: { Authorization: 'Bearer basura' } }), 401);
        await assertHttpError(await fetch(url + '/me', { headers: { Authorization: 'Basic abc' } }), 401);
        const login = await (await post('/login', { correo: 'ana@test.com', password: 'clave1234' })).json();
        const me = await fetch(url + '/me', { headers: { Authorization: 'Bearer ' + login.token } });
        assert.equal(me.status, 200);
        assert.deepEqual((await me.json()).usuario, login.usuario);
        // Un token firmado para un usuario que no existe en esta base se rechaza.
        await assertHttpError(await fetch(url + '/me', { headers: { Authorization: 'Bearer ' + tokens.cliente } }), 401);
    });

    await t.test('logout revoca solo la sesión indicada y rechaza intentos repetidos de login', async () => {
        const a = await (await post('/login', { correo: 'ana@test.com', password: 'clave1234' })).json();
        const b = await (await post('/login', { correo: 'ana@test.com', password: 'clave1234' })).json();
        const autorizado = (token) => ({ Authorization: 'Bearer ' + token });
        assert.equal((await fetch(url + '/logout', { method: 'POST', headers: autorizado(a.token) })).status, 204);
        await assertHttpError(await fetch(url + '/me', { headers: autorizado(a.token) }), 401);
        assert.equal((await fetch(url + '/me', { headers: autorizado(b.token) })).status, 200);
        for (let i = 0; i < 8; i++) await assertHttpError(await post('/login', { correo: 'limit@test.com', password: 'ficticia' }), 401);
        const limite = await post('/login', { correo: 'limit@test.com', password: 'ficticia' });
        assert.ok(Number(limite.headers.get('Retry-After')) > 0);
        await assertHttpError(limite, 429);
    });

    await t.test('un token expirado se rechaza con un mensaje claro', async () => {
        const jwt = require('../services/auth/node_modules/jsonwebtoken');
        const vencido = jwt.sign({ rol: 'cliente', nombre: 'Ana' }, process.env.JWT_SECRET,
            { subject: '10', issuer: 'tienda-auth', audience: 'tienda-api', expiresIn: -10 });
        const body = await assertHttpError(await fetch(url + '/me', { headers: { Authorization: 'Bearer ' + vencido } }), 401);
        assert.equal(body.message, 'La sesión expiró');
        const otroEmisor = jwt.sign({ rol: 'administrador' }, process.env.JWT_SECRET, { subject: '10', issuer: 'otro' });
        await assertHttpError(await fetch(url + '/me', { headers: { Authorization: 'Bearer ' + otroEmisor } }), 401);
    });
});
