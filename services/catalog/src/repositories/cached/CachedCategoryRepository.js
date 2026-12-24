// Decorador de CategoryRepository con caché del listado público de categorías.
// El listado de productos incluye el nombre de la categoría, por eso también se invalida.
const { cacheKeys } = require('../../infrastructure/cache/cacheKeys');

class CachedCategoryRepository {
    constructor({ inner, cache }) {
        this.inner = inner;
        this.cache = cache;
    }

    listar(db) {
        if (db) return this.inner.listar(db);
        return this.cache.obtener(cacheKeys.categorias, () => this.inner.listar());
    }

    obtener(id, db) { return this.inner.obtener(id, db); }

    async crear(datos, db) {
        const categoria = await this.inner.crear(datos, db);
        await this.invalidar();
        return categoria;
    }

    async actualizar(id, datos, db) {
        const categoria = await this.inner.actualizar(id, datos, db);
        await this.invalidar();
        return categoria;
    }

    async eliminar(id, db) {
        const categoria = await this.inner.eliminar(id, db);
        await this.invalidar();
        return categoria;
    }

    invalidar() {
        return this.cache.invalidar([cacheKeys.categorias, cacheKeys.productosPublicos]);
    }
}

module.exports = { CachedCategoryRepository };
