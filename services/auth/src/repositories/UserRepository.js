// Acceso a datos de usuarios y roles en auth_db. Todo el SQL de usuarios vive aquí.
const { ROLES } = require('@tienda/shared');

const SELECT_USUARIO = `
    SELECT u.id, u.nombre, u.apellido, u.correo, u.password_hash, u.activo, r.nombre AS rol
    FROM usuarios u
    INNER JOIN roles r ON r.id = u.rol_id`;

class UserRepository {
    constructor({ pool }) {
        this.pool = pool;
    }

    async buscarPorCorreo(correo) {
        const resultado = await this.pool.query(`${SELECT_USUARIO} WHERE LOWER(u.correo) = LOWER($1)`, [correo]);
        return resultado.rows[0] || null;
    }

    async buscarPorId(id) {
        const resultado = await this.pool.query(`${SELECT_USUARIO} WHERE u.id = $1`, [id]);
        return resultado.rows[0] || null;
    }

    // Lanza el error de PostgreSQL tal cual (23505 si el correo ya existe).
    async insertarCliente({ nombre, apellido, correo, passwordHash }) {
        const resultado = await this.pool.query(
            `INSERT INTO usuarios (rol_id, nombre, apellido, correo, password_hash)
         SELECT r.id, $1, $2, $3, $4 FROM roles r WHERE r.nombre = $5
         RETURNING id, nombre, apellido, correo`,
            [nombre, apellido, correo, passwordHash, ROLES.CLIENTE]
        );
        if (resultado.rowCount === 0) throw new Error('No existe el rol cliente en la base de datos');
        return { ...resultado.rows[0], rol: ROLES.CLIENTE };
    }

    // Crea un administrador o promueve una cuenta existente (scripts/crear-admin.cjs).
    // Devuelve el id o null si no existe el rol administrador.
    async crearOPromoverAdministrador({ nombre, correo, passwordHash }) {
        const resultado = await this.pool.query(
            `INSERT INTO usuarios (rol_id, nombre, correo, password_hash)
         SELECT id, $1, $2, $3 FROM roles WHERE nombre = 'administrador'
         ON CONFLICT ((LOWER(correo))) DO UPDATE
            SET rol_id = EXCLUDED.rol_id,
                password_hash = EXCLUDED.password_hash,
                activo = TRUE,
                actualizado_en = NOW()
         RETURNING id`,
            [nombre, correo, passwordHash]
        );
        return resultado.rowCount === 0 ? null : resultado.rows[0].id;
    }
}

module.exports = { UserRepository };
