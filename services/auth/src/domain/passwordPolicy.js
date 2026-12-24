// Política de contraseñas locales.
// bcrypt solo usa los primeros 72 bytes; se rechaza lo que exceda para no truncar en silencio.
const BYTES_MAXIMOS = 72;
const LARGO_MINIMO = 8;

// Devuelve el mensaje de error o null si la contraseña cumple la política (registro).
function validarPassword(password) {
    if (typeof password !== 'string' || password.length < LARGO_MINIMO) return 'La contraseña debe tener al menos 8 caracteres';
    if (Buffer.byteLength(password, 'utf8') > BYTES_MAXIMOS) return 'La contraseña admite hasta 72 bytes';
    if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(password) || !/\d/.test(password)) {
        return 'La contraseña debe incluir letras y números';
    }
    return null;
}

// En el login solo se comprueba que la contraseña sea utilizable por bcrypt.
function passwordDeLoginUtilizable(password) {
    return typeof password === 'string' && Boolean(password) && Buffer.byteLength(password) <= BYTES_MAXIMOS;
}

module.exports = { validarPassword, passwordDeLoginUtilizable, BYTES_MAXIMOS };
