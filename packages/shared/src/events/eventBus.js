// Bus de eventos de tiempo real (patrón Publicador/Suscriptor).
// Sales PUBLICA eventos de negocio; el servicio Realtime se SUSCRIBE y los envía por Socket.IO.
// Ninguno conoce al otro: solo comparten el canal y el formato del mensaje.
//
// Mensaje: { evento: 'order:new', salas: ['admins', 'usuario:5'], datos: {...}, origen, emitidoEn }
//   salas vacío = para todos los clientes conectados (incluidos los anónimos).
//
// Implementaciones (Strategy):
//   - RedisEventBus: entre procesos y contenedores (Redis pub/sub). Es la de Docker.
//   - MemoryEventBus: dentro de un mismo proceso (pruebas y arranque local sin Redis).

const CANAL_TIEMPO_REAL = 'tienda:tiempo-real';
// Sala de administradores: ven todos los pedidos (el nombre del canal se conserva por compatibilidad).
const SALA_ADMINS = 'admins';
const salaUsuario = (id) => `usuario:${id}`;

function crearMensaje({ evento, salas = [], datos = null, origen }) {
    if (typeof evento !== 'string' || !evento) throw new TypeError('El evento es obligatorio');
    return { evento, salas, datos, origen, emitidoEn: new Date().toISOString() };
}

function mensajeValido(m) {
    return Boolean(m && typeof m.evento === 'string' && m.evento && Array.isArray(m.salas) &&
        m.salas.every((s) => typeof s === 'string'));
}

// Entrega síncrona a los suscriptores del mismo proceso.
class MemoryEventBus {
    constructor() {
        this.suscriptores = new Set();
        this.nombre = 'memoria';
    }

    async publicar(mensaje) {
        for (const alRecibir of this.suscriptores) alRecibir(mensaje);
    }

    async suscribir(alRecibir) {
        this.suscriptores.add(alRecibir);
        return async () => { this.suscriptores.delete(alRecibir); };
    }
}

// Redis pub/sub. Recibe clientes de node-redis ya creados por el servicio (así esta
// librería no depende de 'redis'). Publicar nunca lanza: un aviso de tiempo real perdido
// no debe hacer fallar una compra ya confirmada; los clientes vuelven a consultar al reconectar.
class RedisEventBus {
    /** @param {{ publicador?, suscriptor?, logger, canal?: string }} opciones */
    constructor({ publicador, suscriptor, logger, canal = CANAL_TIEMPO_REAL }) {
        this.publicador = publicador;
        this.suscriptor = suscriptor;
        this.logger = logger;
        this.canal = canal;
        this.nombre = 'redis';
    }

    async publicar(mensaje) {
        try {
            if (!this.publicador?.isReady) throw new Error('Bus de eventos no conectado');
            await this.publicador.publish(this.canal, JSON.stringify(mensaje));
        } catch {
            this.logger.warn('No se pudo publicar el evento de tiempo real', {
                type: 'application', event: 'realtime_event_not_published', realtimeEvent: mensaje.evento
            });
        }
    }

    async suscribir(alRecibir) {
        await this.suscriptor.subscribe(this.canal, (texto) => {
            let mensaje;
            try { mensaje = JSON.parse(texto); } catch { mensaje = null; }
            if (mensajeValido(mensaje)) alRecibir(mensaje);
            else this.logger.warn('Evento de tiempo real descartado', { type: 'security', event: 'realtime_event_invalid' });
        });
        return () => this.suscriptor.unsubscribe(this.canal);
    }
}

module.exports = {
    CANAL_TIEMPO_REAL, SALA_ADMINS, salaUsuario, crearMensaje, mensajeValido, MemoryEventBus, RedisEventBus
};
