// Intentos de login en la memoria del proceso (ventana fija por clave).
// Es la regla original: solo vale para una réplica y se pierde al reiniciar.
const { LoginAttemptStore } = require('./LoginAttemptStore');

class MemoryLoginAttemptStore extends LoginAttemptStore {
    /** @param {{ capacidad?: number, ahora?: () => number }} [opciones] */
    constructor({ capacidad = 10_000, ahora = Date.now } = {}) {
        super();
        this.capacidad = capacidad;
        this.ahora = ahora;
        this.intentos = new Map();
        this.limpiarEn = 0;
    }

    async registrar(clave, maximo, ventanaMs) {
        const ahora = this.ahora();
        this.#limpiarVencidos(ahora, ventanaMs);

        const anterior = this.intentos.get(clave);
        const intento = anterior?.fin > ahora ? anterior : { cantidad: 0, fin: ahora + ventanaMs };
        // Con el mapa lleno no se aceptan claves nuevas (evita agotar memoria con correos inventados).
        if (intento.cantidad >= maximo || (!this.intentos.has(clave) && this.intentos.size >= this.capacidad)) {
            return { permitido: false, reintentarEnMs: intento.fin - ahora };
        }
        this.intentos.set(clave, { fin: intento.fin, cantidad: intento.cantidad + 1 });
        return { permitido: true, reintentarEnMs: 0 };
    }

    #limpiarVencidos(ahora, ventanaMs) {
        if (ahora < this.limpiarEn) return;
        for (const [clave, intento] of this.intentos) if (intento.fin <= ahora) this.intentos.delete(clave);
        this.limpiarEn = ahora + ventanaMs;
    }
}

module.exports = { MemoryLoginAttemptStore };
