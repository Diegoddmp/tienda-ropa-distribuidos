// Dinero en centavos enteros (sin errores de coma flotante).

// Precio NUMERIC de PostgreSQL ("15.5", "15.50") → 1550.
function convertirCentavos(precio) {
    const partes = String(precio).split('.');
    const entero = partes[0];
    const decimal = (partes[1] || '').padEnd(2, '0').slice(0, 2);
    return Number(entero) * 100 + Number(decimal);
}

function centavosATexto(centavos) {
    return (centavos / 100).toFixed(2);
}

// Capacidad de NUMERIC(10,2).
const TOTAL_MAXIMO_CENTAVOS = 9999999999;

module.exports = { convertirCentavos, centavosATexto, TOTAL_MAXIMO_CENTAVOS };
