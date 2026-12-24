// Traduce errores del driver de MongoDB a AppError (respuesta uniforme del servicio).
const { AppError } = require('@tienda/shared');

const MENSAJE_NO_DISPONIBLE = 'La base de logs no está disponible';

function esErrorDeMongo(error) {
    return /^Mongo/.test(error?.name || '');
}

function aAppError(error) {
    if (error instanceof AppError || !esErrorDeMongo(error)) return error;
    if (error.code === 50) { // MaxTimeMSExpired
        return new AppError(504, 'La consulta de logs tardó demasiado', { action: 'Reduzca el rango de fechas o agregue filtros.' });
    }
    return new AppError(503, MENSAJE_NO_DISPONIBLE);
}

// Ejecuta una operación de MongoDB y traduce sus errores.
async function conMongo(operacion) {
    try {
        return await operacion();
    } catch (error) {
        throw aAppError(error);
    }
}

module.exports = { conMongo, aAppError, esErrorDeMongo, MENSAJE_NO_DISPONIBLE };
