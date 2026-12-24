// Validaciones de identificadores comunes a todos los servicios.
const MAX_INTEGER = 2147483647;

// INTEGER de PostgreSQL (1 .. 2^31-1), recibido como texto o número.
function idEnteroValido(id) {
    return /^\d+$/.test(String(id)) && Number(id) > 0 && Number(id) <= MAX_INTEGER;
}

// BIGINT de PostgreSQL recibido como texto.
function idBigintValido(id) {
    return /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n;
}

// "1,2,3" → [1, 2, 3] sin repetidos; null si el formato no es válido (máximo 500 ids).
function listaIds(texto) {
    if (typeof texto !== 'string' || !/^\d+(,\d+){0,499}$/.test(texto)) return null;
    const ids = [...new Set(texto.split(',').map(Number))];
    return ids.every((id) => id > 0 && id <= MAX_INTEGER) ? ids : null;
}

module.exports = { MAX_INTEGER, idEnteroValido, idBigintValido, listaIds };
