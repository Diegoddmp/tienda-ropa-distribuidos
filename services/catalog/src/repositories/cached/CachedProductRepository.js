// Decorador de ProductRepository con caché (patrón Decorator + cache-aside).
// Tiene la misma interfaz que el repositorio real, así que los servicios no saben si hay
// caché (LSP). Lecturas públicas → caché; escrituras → repositorio real + invalidación.
const { cacheKeys } = require('../../infrastructure/cache/cacheKeys');

class CachedProductRepository {
    /** @param {{ inner: import('../ProductRepository').ProductRepository, cache: import('../../infrastructure/cache/CacheAside').CacheAside }} deps */
    constructor({ inner, cache }) {
        this.inner = inner;
        this.cache = cache;
    }

    // ---------- lecturas cacheadas (solo sin transacción) ----------

    listarPublicos(db) {
        if (db) return this.inner.listarPublicos(db);
        return this.cache.obtener(cacheKeys.productosPublicos, () => this.inner.listarPublicos());
    }

    obtenerPublico(id, db) {
        if (db) return this.inner.obtenerPublico(id, db);
        return this.cache.obtener(cacheKeys.productoPublico(id), () => this.inner.obtenerPublico(id));
    }

    // ---------- lecturas sin caché ----------

    listarAdministracion(db) { return this.inner.listarAdministracion(db); }
    existeVisible(id, db) { return this.inner.existeVisible(id, db); }
    bloquearVisible(id, db) { return this.inner.bloquearVisible(id, db); }

    // ---------- escrituras: delegan e invalidan ----------

    async crear(datos, db) {
        const producto = await this.inner.crear(datos, db);
        await this.invalidar(producto?.id);
        return producto;
    }

    async actualizar(id, datos, db) {
        const producto = await this.inner.actualizar(id, datos, db);
        await this.invalidar(id);
        return producto;
    }

    async desactivar(id, db) {
        const producto = await this.inner.desactivar(id, db);
        await this.invalidar(id);
        return producto;
    }

    async habilitarInventario(id, db) {
        await this.inner.habilitarInventario(id, db);
        await this.invalidar(id);
    }

    // También la usan los servicios DESPUÉS del COMMIT de una transacción, para que ningún
    // lector vuelva a guardar en la caché datos previos a la confirmación.
    invalidar(id) {
        const claves = [cacheKeys.productosPublicos];
        if (id != null) claves.push(cacheKeys.productoPublico(id));
        return this.cache.invalidar(claves);
    }
}

module.exports = { CachedProductRepository };
