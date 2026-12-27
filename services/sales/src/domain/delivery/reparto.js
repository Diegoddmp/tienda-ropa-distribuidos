// Reglas del reparto simulado: cuánto tarda cada tramo y cuánto suma cambiar de lugar.
const { distanciaKm, posicionEn } = require('./ruta');
const { caminoMasCorto } = require('./calles');

// Solo dentro de la ciudad: 15 km desde La Carolina cubren Quito urbano, del sur (Quitumbe) al norte (Carcelén).
// El exprés se promete solo si el estimado cabe en 1 hora; lo más lejano va con envío normal.
const COBERTURA_KM = 15;
const EXPRES_MAX_MIN = 60;
const VELOCIDAD_KMH = 20; // Máximo en la ciudad: avenidas a 20 km/h y calles a 12 km/h (calles.js).
const PREPARACION_MIN = 10; // Empacar y salir de la tienda.
// El recorrido EN VIVO se ve más rápido para poder probarlo (REPARTO_ACELERACION=1 = tiempo real).
const ACELERACION = Math.max(1, Number(process.env.REPARTO_ACELERACION) || 5);
const DURACION_MINIMA = 60;
const RECARGO_CENTAVOS = { base: 100, porKm: 50, maximo: 500 };

// Destino de ejemplo para pedidos anteriores a la dirección obligatoria: siempre igual para un pedido.
function destinoInicial(pedidoId, tienda) {
    const angulo = (Number(pedidoId) * 137.5) % 360 * Math.PI / 180;
    const radio = 0.018 + (Number(pedidoId) % 5) * 0.002;
    return { lat: tienda.lat + Math.sin(angulo) * radio, lng: tienda.lng + Math.cos(angulo) * radio };
}

const enCobertura = (tienda, destino) => distanciaKm(tienda, destino) <= COBERTURA_KM;

/** Minutos REALES que se le prometen al cliente: preparación + el camino más corto (Dijkstra). */
const minutosEstimados = (tienda, destino) => PREPARACION_MIN + Math.ceil(caminoMasCorto(tienda, destino).minutos);

function recargoCentavos(anterior, nuevo) {
    const { base, porKm, maximo } = RECARGO_CENTAVOS;
    return Math.min(maximo, base + Math.round(distanciaKm(anterior, nuevo) * porKm));
}

// Corregir la dirección es gratis mientras el pedido no se prepara; después tiene recargo.
const cambioConRecargo = (entrega, estado) => estado !== 'pendiente' && (entrega.destino_elegido || estado === 'enviado');

/** Avance de un tramo. La posición depende solo del tiempo: igual en cada réplica. `desde` nulo = aún no empieza. */
function calcularTramo({ origen, destino, desde }, ahora = Date.now()) {
    // La ruta es el camino más corto por calles (Dijkstra); su tiempo real se acelera para la demostración.
    const { puntos: ruta, minutos } = caminoMasCorto(origen, destino);
    const duracion = Math.round(Math.max(DURACION_MINIMA, minutos * 60 / ACELERACION));
    const transcurrido = desde ? Math.min(duracion, Math.max(0, (ahora - new Date(desde).getTime()) / 1000)) : 0;
    return { ruta, duracion, transcurrido, llego: transcurrido >= duracion, posicion: posicionEn(ruta, transcurrido / duracion) };
}

const destinoDe = (entrega) => ({ lat: entrega.destino_lat, lng: entrega.destino_lng });

// El repartidor salió, pero antes tiene otras paradas.
const esperaTurno = (entrega, estado) => estado === 'enviado' && Boolean(entrega.viaje_id) && !entrega.tramo_desde;

function calcularRecorrido(entrega, pedido, ahora = Date.now()) {
    const enCamino = pedido.estado === 'enviado' && !esperaTurno(entrega, pedido.estado);
    const tramo = calcularTramo({
        origen: { lat: entrega.origen_lat, lng: entrega.origen_lng }, destino: destinoDe(entrega),
        desde: enCamino ? (entrega.tramo_desde ?? pedido.actualizado_en) : null
    }, ahora);
    if (pedido.estado !== 'entregado') return tramo;
    return { ...tramo, transcurrido: tramo.duracion, llego: true, posicion: destinoDe(entrega) };
}

module.exports = {
    COBERTURA_KM, VELOCIDAD_KMH, PREPARACION_MIN, EXPRES_MAX_MIN, minutosEstimados, destinoInicial, enCobertura, recargoCentavos, cambioConRecargo, calcularTramo, calcularRecorrido, destinoDe, esperaTurno
};
