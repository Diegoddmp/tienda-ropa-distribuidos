// Datos de entrega que el cliente da al pagar: dónde y a qué teléfono.
// El cliente elige envío normal (siguiente jornada) o exprés; el servidor decide si el exprés sigue disponible (horario.js).
const { AppError } = require('@tienda/shared');
const { COBERTURA_KM, EXPRES_MAX_MIN, enCobertura, minutosEstimados } = require('./reparto');
const { planificarEntrega, TIPOS_ENVIO } = require('./horario');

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

function validarEntrega(entrega, tienda, ahora = new Date()) {
    if (!entrega || typeof entrega !== 'object') throw new AppError(400, 'Faltan los datos de entrega');
    const destino = leerPunto(entrega);
    asegurarCobertura(tienda, destino);
    const { telefono, tipo_envio: tipo = 'normal' } = entrega;
    if (!TIPOS_ENVIO.includes(tipo)) throw new AppError(400, 'Elija envío normal o servicio exprés');
    if (typeof telefono !== 'string' || !/^\+?[\d\s-]{7,20}$/.test(telefono.trim())) throw new AppError(400, 'Escriba un teléfono de contacto válido');
    // El día lo pone el reloj de la tienda, nunca el navegador.
    const plan = planificarEntrega(tienda.zona, { libre: tienda.horarioLibre, tipo }, ahora);
    if (!plan) {
        throw new AppError(409, 'El servicio exprés ya no está disponible: se activa de lunes a sábado, de 09:00 a 15:00', {
            action: 'Elija envío normal: sale en la siguiente jornada desde las 08:00. No se realizó ningún cobro.'
        });
    }
    const { tipoEnvio, fechaEntrega, inmediata } = plan;
    const minutos = minutosEstimados(tienda, destino);
    if (inmediata && minutos > EXPRES_MAX_MIN) {
        throw new AppError(409, `Ese lugar queda a unos ${minutos} min: el servicio exprés solo llega a donde se puede entregar en menos de 1 hora`, {
            action: 'Elija envío normal: sale en la siguiente jornada desde las 08:00. No se realizó ningún cobro.'
        });
    }
    return {
        destino, tipoEnvio, fechaEntrega, inmediata, minutos, telefono: telefono.trim(),
        direccion: leerDireccion(entrega.direccion), referencia: leerReferencia(entrega.referencia)
    };
}

module.exports = { validarEntrega, leerPunto, leerDireccion, leerReferencia, asegurarCobertura, fechaLocal };
