// Reglas de negocio del registro de cuentas (sin Express ni base de datos).
// También las usa scripts/crear-admin.cjs.
const { validarPassword } = require('./passwordPolicy');

const CORREO_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LARGO_MAXIMO_NOMBRE = 100;
const LARGO_MAXIMO_CORREO = 180;

function texto(valor) {
    return typeof valor === 'string' ? valor.trim() : '';
}

function normalizarCorreo(valor) {
    return texto(valor).toLowerCase();
}

// Devuelve el mensaje del primer dato inválido o null si todo es correcto.
function validarRegistro(body) {
    const nombre = texto(body.nombre);
    const apellido = texto(body.apellido);
    const correo = normalizarCorreo(body.correo);

    if (!nombre || [...nombre].length > LARGO_MAXIMO_NOMBRE) return 'El nombre es obligatorio y admite hasta 100 caracteres';
    if ([...apellido].length > LARGO_MAXIMO_NOMBRE) return 'El apellido admite hasta 100 caracteres';
    if (!CORREO_VALIDO.test(correo) || correo.length > LARGO_MAXIMO_CORREO) return 'El correo no es válido';
    return validarPassword(body.password);
}

// Datos ya normalizados para guardar (se llama después de validarRegistro).
function datosRegistro(body) {
    return {
        nombre: texto(body.nombre),
        apellido: texto(body.apellido),
        correo: normalizarCorreo(body.correo)
    };
}

module.exports = { validarRegistro, datosRegistro, normalizarCorreo, texto, CORREO_VALIDO };
