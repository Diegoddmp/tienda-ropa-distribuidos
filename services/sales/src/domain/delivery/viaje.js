// Reglas de un viaje con varias paradas: en qué orden se entrega y cuándo se llega a cada una.
const { distanciaKm, trazarRuta } = require('./ruta');
const { calcularRecorrido, calcularTramo, destinoDe } = require('./reparto');

const PARADAS_MAXIMAS = 8;
const ESPERA_POR_PARADA = 45; // Segundos estimados mientras el cliente recibe.

// Siempre sigue por la parada más cercana.
function ordenarParadas(origen, entregas) {
    const faltan = [...entregas];
    const ordenadas = [];
    let punto = origen;
    while (faltan.length) {
        const [cerca] = faltan.toSorted((a, b) => distanciaKm(punto, destinoDe(a)) - distanciaKm(punto, destinoDe(b)));
        faltan.splice(faltan.indexOf(cerca), 1);
        ordenadas.push(cerca);
        punto = destinoDe(cerca);
    }
    return ordenadas;
}

/**
 * @param entregas paradas sin entregar, en orden; la primera es el tramo actual.
 * @returns segundos hasta cada parada (por pedido) y hasta volver a la tienda.
 */
function estimarViaje(entregas, tienda, ahora = Date.now()) {
    const llegadas = new Map();
    let total = 0;
    let punto = null;
    for (const entrega of entregas) {
        const tramo = punto ? calcularTramo({ origen: punto, destino: destinoDe(entrega) }, ahora) : calcularRecorrido(entrega, { estado: 'enviado' }, ahora);
        total += tramo.duracion - tramo.transcurrido;
        llegadas.set(String(entrega.pedido_id), total);
        total += ESPERA_POR_PARADA;
        punto = destinoDe(entrega);
    }
    return { llegadas, regreso: punto ? total + calcularTramo({ origen: punto, destino: tienda }, ahora).duracion : 0 };
}

/**
 * Camino completo: tienda → cada parada → tienda. Lo ya recorrido va como 'hecho'.
 * @param paradas todas las del viaje, en orden.
 * @param regresoDesde punto donde empezó a volver, o null si aún entrega.
 */
function trazarViaje(paradas, tienda, regresoDesde = null) {
    const tramos = [];
    let punto = { lat: tienda.lat, lng: tienda.lng };
    for (const parada of paradas) {
        const entregada = parada.estado === 'entregado';
        // Se entregó antes de su turno: el repartidor no pasa por ahí.
        if (entregada && !parada.tramo_desde) continue;
        const origen = parada.tramo_desde ? { lat: parada.origen_lat, lng: parada.origen_lng } : punto;
        punto = destinoDe(parada);
        tramos.push({ pedido_id: Number(parada.pedido_id), estado: entregada ? 'hecho' : parada.tramo_desde ? 'actual' : 'pendiente', ruta: trazarRuta(origen, punto) });
    }
    const final = { lat: tienda.lat, lng: tienda.lng };
    return [...tramos, { pedido_id: null, estado: regresoDesde ? 'actual' : 'pendiente', ruta: trazarRuta(regresoDesde ?? punto, final) }];
}

const enMinutos = (segundos) => {
    const minutos = Math.max(1, Math.ceil(segundos / 60));
    return minutos === 1 ? '1 minuto' : `${minutos} minutos`;
};

module.exports = { PARADAS_MAXIMAS, ordenarParadas, estimarViaje, trazarViaje, enMinutos };
