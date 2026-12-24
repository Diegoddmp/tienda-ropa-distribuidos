// Decorador de VariantRepository: las variantes visibles forman parte del listado público
// de productos en caché, así que cada escritura de variantes lo invalida.
// Las lecturas de variantes no se cachean (se consultan junto con el stock en vivo).
const { cacheKeys } = require('../../infrastructure/cache/cacheKeys');

class CachedVariantRepository {
    constructor({ inner, cache }) {
        this.inner = inner;
        this.cache = cache;
    }

    listarVisibles(productoId, id, db) { return this.inner.listarVisibles(productoId, id, db); }
    datosInternos(ids, db) { return this.inner.datosInternos(ids, db); }

    async crearInicial(datos, db) {
        const variante = await this.inner.crearInicial(datos, db);
        await this.invalidar();
        return variante;
    }

    async crear(datos, db) {
        const variante = await this.inner.crear(datos, db);
        await this.invalidar();
        return variante;
    }

    async actualizar(productoId, id, datos, db) {
        const variante = await this.inner.actualizar(productoId, id, datos, db);
        await this.invalidar();
        return variante;
    }

    async desactivar(productoId, id, db) {
        const variante = await this.inner.desactivar(productoId, id, db);
        await this.invalidar();
        return variante;
    }

    async habilitarInventario(ids, db) {
        await this.inner.habilitarInventario(ids, db);
        await this.invalidar();
    }

    invalidar() {
        return this.cache.invalidar([cacheKeys.productosPublicos]);
    }
}

module.exports = { CachedVariantRepository };
