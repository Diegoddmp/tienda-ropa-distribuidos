// Acceso a datos de la tabla categorias.
// Los métodos devuelven la fila afectada o null si no existe; el servicio decide el error.

class CategoryRepository {
    constructor({ pool }) {
        this.pool = pool;
    }

    async listar(db = this.pool) {
        const { rows } = await db.query('SELECT id, nombre, descripcion FROM categorias ORDER BY id');
        return rows;
    }

    async obtener(id, db = this.pool) {
        const { rows } = await db.query('SELECT * FROM categorias WHERE id = $1', [id]);
        return rows[0] || null;
    }

    async crear({ nombre, descripcion }, db = this.pool) {
        const { rows } = await db.query(
            'INSERT INTO categorias (nombre, descripcion) VALUES ($1, $2) RETURNING *', [nombre, descripcion]
        );
        return rows[0];
    }

    async actualizar(id, { nombre, descripcion }, db = this.pool) {
        const { rows } = await db.query(
            'UPDATE categorias SET nombre = $1, descripcion = $2 WHERE id = $3 RETURNING *',
            [nombre, descripcion, id]
        );
        return rows[0] || null;
    }

    async eliminar(id, db = this.pool) {
        const { rows } = await db.query('DELETE FROM categorias WHERE id = $1 RETURNING id', [id]);
        return rows[0] || null;
    }

    // Sin caché no hay nada que invalidar; el decorador con caché sí lo implementa.
    async invalidar() {}
}

module.exports = { CategoryRepository };
