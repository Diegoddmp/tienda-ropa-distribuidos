// Acceso a datos de la gestión de usuarios (auth_db). Separado de UserRepository, que usan
// el login y el registro: cada caso de uso depende solo de las consultas que necesita.
const { ROLES } = require('@tienda/shared');

const COLUMNAS = 'u.id, u.nombre, u.apellido, u.correo, u.activo, u.creado_en, r.nombre AS rol';
const DESDE = 'FROM usuarios u INNER JOIN roles r ON r.id = u.rol_id';

// % y _ del texto buscado se tratan como caracteres normales de LIKE.
const patronLike = (texto) => `%${texto.replace(/[\\%_]/g, '\\$&')}%`;

class UserAdminRepository {
    constructor({ pool }) {
        this.pool = pool;
    }

    async listar({ buscar, rol, activo, pagina, limite }, db = this.pool) {
        const condiciones = [];
        const valores = [];
        const agregar = (crear, valor) => { valores.push(valor); condiciones.push(crear('$' + valores.length)); };
        if (buscar) agregar((p) => `(u.nombre || ' ' || u.apellido || ' ' || u.correo) ILIKE ${p}`, patronLike(buscar));
        if (rol) agregar((p) => `r.nombre = ${p}`, rol);
        if (activo !== null) agregar((p) => `u.activo = ${p}`, activo);
        const donde = condiciones.length ? 'WHERE ' + condiciones.join(' AND ') : '';

        const conteo = await db.query(`SELECT COUNT(*)::int AS total ${DESDE} ${donde}`, valores);
        const { rows } = await db.query(
            `SELECT ${COLUMNAS} ${DESDE} ${donde}
             ORDER BY u.id LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
            [...valores, limite, (pagina - 1) * limite]
        );
        return { usuarios: rows, total: conteo.rows[0].total };
    }

    async listarRoles(db = this.pool) {
        const { rows } = await db.query('SELECT nombre, descripcion FROM roles ORDER BY id');
        return rows;
    }

    // Lanza el error de PostgreSQL tal cual (23505 si el correo ya existe).
    async crear({ nombre, apellido, correo, passwordHash, rol }, db) {
        const { rows } = await db.query(
            `INSERT INTO usuarios (rol_id, nombre, apellido, correo, password_hash)
             SELECT r.id, $1, $2, $3, $4 FROM roles r WHERE r.nombre = $5
             RETURNING id, nombre, apellido, correo, activo, creado_en`,
            [nombre, apellido, correo, passwordHash, rol]
        );
        if (!rows[0]) throw new Error('No existe el rol en la base de datos: ' + rol);
        return { ...rows[0], rol };
    }

    // Bloquea (FOR UPDATE, en orden de id) y cuenta los administradores activos.
    async bloquearAdministradoresActivos(db) {
        const { rowCount } = await db.query(
            `SELECT u.id ${DESDE} WHERE r.nombre = $1 AND u.activo ORDER BY u.id FOR UPDATE OF u`, [ROLES.ADMIN]
        );
        return rowCount;
    }

    async bloquear(id, db) {
        const { rows } = await db.query(`SELECT ${COLUMNAS} ${DESDE} WHERE u.id = $1 FOR UPDATE OF u`, [id]);
        return rows[0] || null;
    }

    async actualizarAcceso(id, { rol, activo }, db) {
        const { rowCount } = await db.query(
            `UPDATE usuarios u SET rol_id = r.id, activo = $3, actualizado_en = NOW()
             FROM roles r WHERE u.id = $1 AND r.nombre = $2`,
            [id, rol, activo]
        );
        if (!rowCount) throw new Error('No existe el rol en la base de datos: ' + rol);
    }
}

module.exports = { UserAdminRepository };
