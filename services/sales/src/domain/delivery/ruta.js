// Geometría del reparto simulado: distancia, ruta y posición según el avance. Funciones puras.
const KM_POR_GRADO = 111.32;

const punto = (lat, lng) => ({ lat, lng });

// Aproximación plana: suficiente para las distancias de una ciudad.
function distanciaKm(a, b) {
    const dx = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
    return Math.hypot(b.lat - a.lat, dx) * KM_POR_GRADO;
}

// Recorrido en tramos rectos, como cuadras (no consulta calles reales).
function trazarRuta(origen, destino, tramos = 4) {
    const ruta = [origen];
    for (let i = 1; i <= tramos; i++) {
        const previo = ruta.at(-1);
        const lng = origen.lng + (destino.lng - origen.lng) * i / tramos;
        ruta.push(punto(previo.lat, lng), punto(origen.lat + (destino.lat - origen.lat) * i / tramos, lng));
    }
    ruta[ruta.length - 1] = destino;
    return ruta;
}

const largoKm = (ruta) => ruta.slice(1).reduce((suma, p, i) => suma + distanciaKm(ruta[i], p), 0);

// Punto de la ruta para un avance entre 0 y 1.
function posicionEn(ruta, avance) {
    let falta = largoKm(ruta) * Math.min(1, Math.max(0, avance));
    for (let i = 1; i < ruta.length; i++) {
        const tramo = distanciaKm(ruta[i - 1], ruta[i]);
        if (tramo > 0 && falta <= tramo) {
            const f = falta / tramo;
            return punto(ruta[i - 1].lat + (ruta[i].lat - ruta[i - 1].lat) * f, ruta[i - 1].lng + (ruta[i].lng - ruta[i - 1].lng) * f);
        }
        falta -= tramo;
    }
    return ruta.at(-1);
}

module.exports = { distanciaKm, trazarRuta, largoKm, posicionEn };
