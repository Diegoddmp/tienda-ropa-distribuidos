// Casos de uso de administración de usuarios: listar, crear, cambiar rol y activar o desactivar.
// Cada cambio y su registro de auditoría se confirman en la MISMA transacción.
const { AppError, permisosDeRol } = require('@tienda/shared');
const { validarRegistro, datosRegistro } = require('../domain/registration');
const { validarRol, asegurarOtraCuenta, asegurarOtroAdministrador } = require('../domain/userManagement');
const { usuarioAdministrado } = require('../domain/user');

class UserAdminService {
    constructor({ userAdminRepository, auditRepository, passwordHasher, transactions, logger }) {
        this.users = userAdminRepository;
        this.audit = auditRepository;
        this.hasher = passwordHasher;
        this.transactions = transactions;
        this.logger = logger;
    }

    async listar(filtros) {
        const { usuarios, total } = await this.users.listar(filtros);
        return { usuarios: usuarios.map(usuarioAdministrado), total, pagina: filtros.pagina, limite: filtros.limite };
    }

    async listarRoles() {
        const roles = await this.users.listarRoles();
        return roles.map((rol) => ({ ...rol, permisos: permisosDeRol(rol.nombre) }));
    }

    async crear({ body, actorId }) {
        const error = validarRegistro(body);
        if (error) throw new AppError(400, error);
        const rol = validarRol(body.rol);
        const passwordHash = await this.hasher.hash(body.password);

        const usuario = await this.transactions.run('create_user', async (db) => {
            const creado = await this.#insertar({ ...datosRegistro(body), passwordHash, rol }, db);
            await this.audit.registrar({ actorId, accion: 'usuario_creado', usuarioId: creado.id, detalles: { rol } }, db);
            return creado;
        });
        this.#log('Usuario creado por administración', 'user_created', 201);
        return usuarioAdministrado(usuario);
    }

    cambiarRol({ id, rol, actorId }) {
        validarRol(rol);
        return this.#modificar({
            id, actorId, operacion: 'change_user_role', evento: 'user_role_changed', accion: 'usuario_rol_cambiado',
            cambio: (usuario) => ({ rol, activo: usuario.activo }),
            detalles: (usuario) => ({ anterior: usuario.rol, nuevo: rol })
        });
    }

    cambiarEstado({ id, activo, actorId }) {
        if (typeof activo !== 'boolean') throw new AppError(400, 'El campo activo debe ser true o false');
        return this.#modificar({
            id, actorId, operacion: 'change_user_status', evento: 'user_status_changed', accion: 'usuario_estado_cambiado',
            cambio: (usuario) => ({ rol: usuario.rol, activo }),
            detalles: () => ({ activo })
        });
    }

    // Pasos comunes a todo cambio sobre una cuenta existente.
    async #modificar({ id, actorId, operacion, evento, accion, cambio, detalles }) {
        asegurarOtraCuenta(actorId, id);
        const { usuario, cambiado } = await this.transactions.run(operacion, async (db) => {
            // Primero se bloquean los administradores: dos cambios simultáneos no pueden dejar la tienda sin ninguno.
            const administradoresActivos = await this.users.bloquearAdministradoresActivos(db);
            const actual = await this.users.bloquear(id, db);
            if (!actual) throw new AppError(404, 'Usuario no encontrado');

            const nuevo = cambio(actual);
            if (nuevo.rol === actual.rol && nuevo.activo === actual.activo) return { usuario: actual, cambiado: false };
            asegurarOtroAdministrador({
                usuario: actual, rolNuevo: nuevo.rol, activoNuevo: nuevo.activo, administradoresActivos
            });

            await this.users.actualizarAcceso(id, nuevo, db);
            await this.audit.registrar({ actorId, accion, usuarioId: id, detalles: detalles(actual) }, db);
            return { usuario: { ...actual, ...nuevo }, cambiado: true };
        });
        if (cambiado) this.#log('Acceso de usuario modificado', evento, 200);
        return usuarioAdministrado(usuario);
    }

    async #insertar(datos, db) {
        try {
            return await this.users.crear(datos, db);
        } catch (error) {
            if (error.code === '23505') throw new AppError(409, 'El correo ya está registrado', { action: 'Use otro correo o cambie el rol de la cuenta existente.' });
            throw error;
        }
    }

    #log(mensaje, event, status) {
        this.logger.info(mensaje, { type: 'security', event, status });
    }
}

module.exports = { UserAdminService };
