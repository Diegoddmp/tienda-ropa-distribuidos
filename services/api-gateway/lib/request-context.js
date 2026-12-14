// Request ID por petición (X-Request-ID) con AsyncLocalStorage.
// Cada servicio tiene su propia copia en lib/ para que su imagen de Docker sea independiente.
// - El Gateway siempre genera un identificador nuevo para cada petición externa.
// - Los servicios internos conservan el identificador recibido si es válido y, si no, generan uno.
// El logger lee el identificador del contexto, así que los registros de peticiones
// concurrentes no se mezclan.
const { AsyncLocalStorage } = require('node:async_hooks');
const { randomUUID } = require('node:crypto');

const ENCABEZADO = 'x-request-id';
const FORMATO_VALIDO = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const storage = new AsyncLocalStorage();

function requestIdValido(valor) {
    return typeof valor === 'string' && FORMATO_VALIDO.test(valor);
}

function requestIdActual() {
    return storage.getStore()?.requestId;
}

function requestIdMiddleware({ confiarEntrante = true } = {}) {
    return (req, res, next) => {
        const entrante = req.headers[ENCABEZADO];
        const id = confiarEntrante && requestIdValido(entrante) ? entrante : randomUUID();
        req.id = id;
        // El proxy del Gateway y las llamadas internas reenvían este encabezado.
        req.headers[ENCABEZADO] = id;
        res.setHeader('X-Request-ID', id);
        storage.run({ requestId: id }, next);
    };
}

// Ejecuta fn dentro de un contexto con el identificador indicado (útil en pruebas y tareas).
function conRequestId(id, fn) {
    return storage.run({ requestId: id }, fn);
}

module.exports = { requestIdMiddleware, requestIdActual, requestIdValido, conRequestId, ENCABEZADO };
