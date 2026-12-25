// Datos de entrega que el cliente da al pagar: dónde, a qué teléfono y para qué día.
const { AppError } = require('@tienda/shared');
const { COBERTURA_KM, enCobertura } = require('./reparto');

const DIAS_POR_ENVIO = Object.freeze({ hoy: 0, manana: 1 });

function leerPunto({ lat, lng } = {}) {
    const punto = { lat: Number(lat ?? NaN), lng: Number(lng ?? NaN) };
    if (!(Math.abs(punto.lat) <= 90 && Math.abs(punto.lng) <= 180)) throw new AppError(400, 'Marque en el mapa dónde entregar');
    return punto;
}

function leerTexto(valor, { minimo = 0, maximo, mensaje }) {
    const texto = typeof valor === 'string' ? valor.trim() : '';
    if ((valor !== undefined && valor !== null && typeof valor !== 'string') || [...texto].length < minimo || [...texto].length > maximo) {
        throw new AppError(400, mensaje);
    }
    return texto || null;
}

const leerDireccion = (valor) => leerTexto(valor, { minimo: 5, maximo: 200, mensaje: 'Escriba la dirección de entrega (entre 5 y 200 caracteres)' });
const leerReferencia = (valor) => leerTexto(valor, { maximo: 160, mensaje: 'La referencia admite hasta 160 caracteres' });

function asegurarCobertura(tienda, destino) {
    if (!enCobertura(tienda, destino)) {
        throw new AppError(400, `Ese lugar está fuera de la zona de entrega (${COBERTURA_KM} km desde la tienda)`);
    }
}

// Fecha del calendario de la tienda (AAAA-MM-DD), no la del servidor.
const fechaLocal = (zona, ahora = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: zona, dateStyle: 'short' }).format(ahora);

function fechaDeEntrega(tipoEnvio, zona, ahora) {
    const fecha = new Date(`${fechaLocal(zona, ahora)}T00:00:00Z`);
    fecha.setUTCDate(fecha.getUTCDate() + DIAS_POR_ENVIO[tipoEnvio]);
    return fecha.toISOString().slice(0, 10);
}

function validarEntrega(entrega, tienda) {
    if (!entrega || typeof entrega !== 'object') throw new AppError(400, 'Faltan los datos de entrega');
    const destino = leerPunto(entrega);
    asegurarCobertura(tienda, destino);
    const { tipo_envio: tipoEnvio, telefono } = entrega;
    if (typeof tipoEnvio !== 'string' || !Object.hasOwn(DIAS_POR_ENVIO, tipoEnvio)) throw new AppError(400, 'Elija si la entrega es para hoy o para mañana');
    if (typeof telefono !== 'string' || !/^\+?[\d\s-]{7,20}$/.test(telefono.trim())) throw new AppError(400, 'Escriba un teléfono de contacto válido');
    return {
        destino, tipoEnvio, telefono: telefono.trim(),
        direccion: leerDireccion(entrega.direccion), referencia: leerReferencia(entrega.referencia),
        fechaEntrega: fechaDeEntrega(tipoEnvio, tienda.zona)
    };
}

module.exports = { validarEntrega, leerPunto, leerDireccion, leerReferencia, asegurarCobertura, fechaLocal, fechaDeEntrega };
