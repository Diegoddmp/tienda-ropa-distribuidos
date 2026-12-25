// Reglas de un viaje con varias paradas: en qué orden se entrega y cuándo se llega a cada una.
const { distanciaKm } = require('./ruta');
const { calcularRecorrido, calcularTramo, destinoDe } = require('./reparto');

const PARADAS_MAXIMAS = 8;
const ESPERA_POR_PARADA = 45; // Segundos estimados mientras el cliente recibe.

// Primero lo que vence hoy (o antes) y, dentro de cada grupo, siempre la parada más cercana.
function ordenarParadas(origen, entregas, hoy) {
    const vence = (e) => !e.fecha_entrega || e.fecha_entrega <= hoy;
    const ordenadas = [];
    let punto = origen;
    for (const grupo of [entregas.filter(vence), entregas.filter((e) => !vence(e))]) {
        const faltan = [...grupo];
        while (faltan.length) {
            const [cerca] = faltan.toSorted((a, b) => distanciaKm(punto, destinoDe(a)) - distanciaKm(punto, destinoDe(b)));
            faltan.splice(faltan.indexOf(cerca), 1);
            ordenadas.push(cerca);
            punto = destinoDe(cerca);
        }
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

const enMinutos = (segundos) => {
    const minutos = Math.max(1, Math.ceil(segundos / 60));
    return minutos === 1 ? '1 minuto' : `${minutos} minutos`;
};

module.exports = { PARADAS_MAXIMAS, ordenarParadas, estimarViaje, enMinutos };
