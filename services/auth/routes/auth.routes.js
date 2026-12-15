const express = require('express');
const { limitarLogin } = require('../lib/login-limit');
const bcrypt = require('bcryptjs');
const { OAuth2Client } = require('google-auth-library');
const { AppError } = require('../lib/http-errors');
const { ROLES, requerirAutenticacion } = require('../lib/auth');
const { firmarToken } = require('../lib/tokens');
const { logger } = require('../lib/logger');

const COSTO_BCRYPT = 10;
// Hash válido de una contraseña que nadie conoce. Se compara cuando el correo no existe
// para que el login tarde lo mismo y no revele qué correos están registrados.
const HASH_FICTICIO = bcrypt.hashSync('contraseña-que-no-existe', COSTO_BCRYPT);
// Las cuentas creadas con Google no tienen contraseña local.
const SIN_PASSWORD_LOCAL = 'google-oauth';
const CORREO_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CREDENCIALES_INVALIDAS = () => new AppError(401, 'Correo o contraseña incorrectos', {
    action: 'Verifique sus datos. Si se registró con Google, use «Continuar con Google».'
});

function health(_req, res) {
    res.json({ status: 'ok' });
}

function texto(valor) {
    return typeof valor === 'string' ? valor.trim() : '';
}

function normalizarCorreo(valor) {
    return texto(valor).toLowerCase();
}

function validarRegistro(body) {
    const nombre = texto(body.nombre);
    const apellido = texto(body.apellido);
    const correo = normalizarCorreo(body.correo);
    const { password } = body;

    if (!nombre || [...nombre].length > 100) return 'El nombre es obligatorio y admite hasta 100 caracteres';
    if ([...apellido].length > 100) return 'El apellido admite hasta 100 caracteres';
    if (!CORREO_VALIDO.test(correo) || correo.length > 180) return 'El correo no es válido';
    if (typeof password !== 'string' || password.length < 8) return 'La contraseña debe tener al menos 8 caracteres';
    // bcrypt solo usa los primeros 72 bytes; se rechaza lo que exceda para no truncar en silencio.
    if (Buffer.byteLength(password, 'utf8') > 72) return 'La contraseña admite hasta 72 bytes';
    if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(password) || !/\d/.test(password)) {
        return 'La contraseña debe incluir letras y números';
    }
    return null;
}

// Forma pública del usuario: nunca incluye password_hash.
function usuarioPublico(fila) {
    return {
        id: Number(fila.id),
        nombre: fila.nombre,
        apellido: fila.apellido,
        correo: fila.correo,
        rol: fila.rol
    };
}

function respuestaSesion(fila) {
    const usuario = usuarioPublico(fila);
    return { token: firmarToken(usuario), usuario };
}

const SELECT_USUARIO = `
    SELECT u.id, u.nombre, u.apellido, u.correo, u.password_hash, u.activo, r.nombre AS rol
    FROM usuarios u
    INNER JOIN roles r ON r.id = u.rol_id`;

async function buscarPorCorreo(pool, correo) {
    const resultado = await pool.query(`${SELECT_USUARIO} WHERE LOWER(u.correo) = LOWER($1)`, [correo]);
    return resultado.rows[0] || null;
}

async function insertarCliente(pool, { nombre, apellido, correo, passwordHash }) {
    const resultado = await pool.query(
        `INSERT INTO usuarios (rol_id, nombre, apellido, correo, password_hash)
         SELECT r.id, $1, $2, $3, $4 FROM roles r WHERE r.nombre = $5
         RETURNING id, nombre, apellido, correo`,
        [nombre, apellido, correo, passwordHash, ROLES.CLIENTE]
    );
    if (resultado.rowCount === 0) throw new Error('No existe el rol cliente en la base de datos');
    return { ...resultado.rows[0], rol: ROLES.CLIENTE };
}

// Verificador de Google: comprueba firma, emisor, expiración y audiencia (Client ID).
function crearVerificadorGoogle() {
    const cliente = new OAuth2Client();
    return async (credential) => {
        const clientId = process.env.GOOGLE_CLIENT_ID;
        if (!clientId) {
            throw new AppError(503, 'El inicio de sesión con Google no está configurado', {
                action: 'Configure GOOGLE_CLIENT_ID en el servicio Auth.'
            });
        }
        try {
            const ticket = await cliente.verifyIdToken({ idToken: credential, audience: clientId });
            return ticket.getPayload();
        } catch {
            throw new AppError(401, 'No se pudo verificar la cuenta de Google', { action: 'Intente nuevamente.' });
        }
    };
}

function crearAuthRoutes(pool, { verificarGoogle = crearVerificadorGoogle(), loginLimit } = {}) {
    const router = express.Router();

    router.get('/health', health);
    router.use((_req, res, next) => {
        res.setHeader('Cache-Control', 'no-store');
        next();
    });

    // ============================================
    // POST /api/auth/registro: crea una cuenta de cliente
    // ============================================
    router.post('/registro', async (req, res) => {
        const body = req.body ?? {};
        const error = validarRegistro(body);
        if (error) throw new AppError(400, error);

        const passwordHash = await bcrypt.hash(body.password, COSTO_BCRYPT);
        let usuario;
        try {
            usuario = await insertarCliente(pool, {
                nombre: texto(body.nombre),
                apellido: texto(body.apellido),
                correo: normalizarCorreo(body.correo),
                passwordHash
            });
        } catch (errorBd) {
            if (errorBd.code === '23505') {
                throw new AppError(409, 'El correo ya está registrado', { action: 'Inicie sesión o use otro correo.' });
            }
            throw errorBd;
        }

        logger.info('Usuario registrado', { type: 'business', event: 'user_registered', status: 201 });
        res.status(201).json({ mensaje: 'Cuenta creada correctamente', ...respuestaSesion(usuario) });
    });

    // ============================================
    // POST /api/auth/login: correo y contraseña → JWT
    // ============================================
    router.post('/login', limitarLogin(loginLimit), async (req, res) => {
        const { password } = req.body ?? {};
        const correo = normalizarCorreo(req.body?.correo);
        if (!correo || typeof password !== 'string' || !password || Buffer.byteLength(password) > 72) {
            throw new AppError(400, 'Ingrese correo y contraseña');
        }

        const usuario = await buscarPorCorreo(pool, correo);
        const hash = usuario?.password_hash?.startsWith('$2') ? usuario.password_hash : HASH_FICTICIO;
        const coincide = await bcrypt.compare(password, hash);

        if (!usuario || hash === HASH_FICTICIO || !coincide) {
            logger.warn('Inicio de sesión rechazado', { type: 'security', event: 'login_failed', status: 401 });
            throw CREDENCIALES_INVALIDAS();
        }
        if (!usuario.activo) throw new AppError(403, 'La cuenta está desactivada');

        logger.info('Inicio de sesión', { type: 'security', event: 'login_succeeded', status: 200 });
        res.status(200).json({ mensaje: 'Sesión iniciada', ...respuestaSesion(usuario) });
    });

    // ============================================
    // POST /api/auth/google: ID token de Google (OpenID Connect) → JWT propio
    // ============================================
    router.post('/google', async (req, res) => {
        const credential = req.body?.credential;
        if (typeof credential !== 'string' || !credential) {
            throw new AppError(400, 'Falta la credencial de Google');
        }

        const datos = await verificarGoogle(credential);
        const correo = normalizarCorreo(datos?.email);
        if (!correo || datos.email_verified !== true) {
            throw new AppError(401, 'La cuenta de Google no tiene un correo verificado');
        }

        let usuario = await buscarPorCorreo(pool, correo);
        let creado = false;
        if (!usuario) {
            try {
                usuario = await insertarCliente(pool, {
                    nombre: texto(datos.given_name || datos.name || correo.split('@')[0]).slice(0, 100),
                    apellido: texto(datos.family_name).slice(0, 100),
                    correo,
                    passwordHash: SIN_PASSWORD_LOCAL
                });
                usuario.activo = true;
                creado = true;
            } catch (errorBd) {
                // Dos pestañas pudieron crear la misma cuenta a la vez: se usa la que ganó.
                if (errorBd.code !== '23505') throw errorBd;
                usuario = await buscarPorCorreo(pool, correo);
            }
        }
        if (!usuario.activo) throw new AppError(403, 'La cuenta está desactivada');

        logger.info('Inicio de sesión con Google', { type: 'security', event: 'google_login_succeeded', status: creado ? 201 : 200 });
        res.status(creado ? 201 : 200).json({ mensaje: 'Sesión iniciada con Google', ...respuestaSesion(usuario) });
    });

    // ============================================
    // GET /api/auth/me: datos del usuario del token
    // ============================================
    router.post('/logout', requerirAutenticacion, async (req, res) => {
        await pool.query('DELETE FROM sesiones_revocadas WHERE expira_en <= NOW()');
        await pool.query(
            'INSERT INTO sesiones_revocadas (id, expira_en) VALUES ($1, to_timestamp($2)) ON CONFLICT DO NOTHING',
            [req.usuario.jti, req.usuario.exp]
        );
        res.sendStatus(204);
    });

    router.get('/me', requerirAutenticacion, async (req, res) => {
        const revocada = await pool.query('SELECT 1 FROM sesiones_revocadas WHERE id = $1', [req.usuario.jti]);
        if (revocada.rowCount) throw new AppError(401, 'La sesi?n fue cerrada');
        const resultado = await pool.query(`${SELECT_USUARIO} WHERE u.id = $1`, [req.usuario.id]);
        const usuario = resultado.rows[0];
        if (!usuario || !usuario.activo) throw new AppError(401, 'La cuenta ya no está disponible');
        res.status(200).json({ usuario: usuarioPublico(usuario) });
    });

    return router;
}

module.exports = { crearAuthRoutes, health, validarRegistro, SIN_PASSWORD_LOCAL };
