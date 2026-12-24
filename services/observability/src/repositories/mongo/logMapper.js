// Traducción entre el registro de dominio y el documento de MongoDB (colección `logs`).
// Documento: { _id, timestamp: Date, level, service, ...campos permitidos, _q }
//   _id: hash determinista de (fuente, archivo, byte, contenido): reingerir la misma línea
//        produce el mismo _id y MongoDB la rechaza como duplicada.
//   _q:  texto de búsqueda en minúsculas (message, event, path, requestId, operation), calculado
//        con la misma función que usa FileLogStore, para que `q` filtre igual en ambos almacenes.
const { createHash } = require('node:crypto');
const { textoBusqueda } = require('../../domain/logRecord');

function idDeRegistro(servicio, archivo, offset, linea) {
    return createHash('sha256').update(`${servicio}\n${archivo}\n${offset}\n${linea}`).digest('hex').slice(0, 40);
}

function aDocumento(registro, id) {
    const { ms, timestamp: _texto, ...resto } = registro;
    return { _id: id, timestamp: new Date(ms), ...resto, _q: textoBusqueda(registro) };
}

// Documento → registro público (mismo JSON que devuelve FileLogStore).
function aRegistroPublico(doc) {
    const { _id, _q, timestamp, ...resto } = doc;
    return { timestamp: timestamp instanceof Date ? timestamp.toISOString() : timestamp, ...resto };
}

module.exports = { idDeRegistro, aDocumento, aRegistroPublico };
