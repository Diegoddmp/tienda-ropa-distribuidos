function idEnteroValido(id) {
    return /^\d+$/.test(String(id)) && Number(id) > 0 && Number(id) <= 2147483647;
}

function idPedidoValido(id) {
    return /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n;
}

module.exports = { idEnteroValido, idPedidoValido };
