// Reglas del reparto simulado: cuánto tarda cada tramo y cuánto suma cambiar de lugar.
const { distanciaKm, trazarRuta, largoKm, posicionEn } = require('./ruta');

const COBERTURA_KM = 15;
const SEGUNDOS_POR_KM = 40; // Tiempo acelerado, para ver el recorrido completo.
const DURACION = { minima: 60, maxima: 300 };
const RECARGO_CENTAVOS = { base: 100, porKm: 50, maximo: 500 };

// Destino de ejemplo para pedidos anteriores a la dirección obligatoria: siempre igual para un pedido.
function destinoInicial(pedidoId, tienda) {
    const angulo = (Number(pedidoId) * 137.5) % 360 * Math.PI / 180;
    const radio = 0.018 + (Number(pedidoId) % 5) * 0.002;
    return { lat: tienda.lat + Math.sin(angulo) * radio, lng: tienda.lng + Math.cos(angulo) * radio };
}

const enCobertura = (tienda, destino) => distanciaKm(tienda, destino) <= COBERTURA_KM;

function recargoCentavos(anterior, nuevo) {
    const { base, porKm, maximo } = RECARGO_CENTAVOS;
    return Math.min(maximo, base + Math.round(distanciaKm(anterior, nuevo) * porKm));
}

// Corregir la dirección es gratis mientras el pedido no se prepara; después tiene recargo.
const cambioConRecargo = (entrega, estado) => estado !== 'pendiente' && (entrega.destino_elegido || estado === 'enviado');

/** Avance de un tramo. La posición depende solo del tiempo: igual en cada réplica. `desde` nulo = aún no empieza. */
function calcularTramo({ origen, destino, desde }, ahora = Date.now()) {
    const ruta = trazarRuta(origen, destino);
    const duracion = Math.round(Math.min(DURACION.maxima, Math.max(DURACION.minima, largoKm(ruta) * SEGUNDOS_POR_KM)));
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
    COBERTURA_KM, destinoInicial, enCobertura, recargoCentavos, cambioConRecargo, calcularTramo, calcularRecorrido, destinoDe, esperaTurno
};
