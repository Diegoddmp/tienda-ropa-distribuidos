// Casos de uso de categorías.
const { AppError } = require('@tienda/shared');

class CategoryService {
    constructor({ categoryRepository }) {
        this.categories = categoryRepository;
    }

    listar() {
        return this.categories.listar();
    }

    async obtener(id) {
        return encontrada(await this.categories.obtener(id));
    }

    crear(datos) {
        return this.categories.crear(datos);
    }

    async actualizar(id, datos) {
        return encontrada(await this.categories.actualizar(id, datos));
    }

    async eliminar(id) {
        try {
            encontrada(await this.categories.eliminar(id));
        } catch (error) {
            if (error.code === '23503') throw new AppError(409, 'La categoría tiene productos asociados');
            throw error;
        }
    }
}

function encontrada(categoria) {
    if (!categoria) throw new AppError(404, 'Categoría no encontrada');
    return categoria;
}

module.exports = { CategoryService };
