// Modelo público del usuario y constantes de cuenta.
const { ROLES } = require('@tienda/shared');

// Las cuentas creadas con Google no tienen contraseña local.
const SIN_PASSWORD_LOCAL = 'google-oauth';

// Forma pública del usuario: nunca incluye password_hash.
function usuarioPublico(fila) {
    return {
        id: Number(fila.id),
        nombre: fila.nombre,
        apellido: fila.apellido,
        correo: fila.correo,
        rol: fila.rol
    };
}

// Forma que ve la administración: agrega el estado de la cuenta.
function usuarioAdministrado(fila) {
    return { ...usuarioPublico(fila), activo: fila.activo, creado_en: fila.creado_en };
}

// Solo un hash bcrypt real ($2a$, $2b$, $2y$) permite iniciar sesión con contraseña.
function tienePasswordLocal(fila) {
    return Boolean(fila?.password_hash?.startsWith('$2'));
}

module.exports = { ROLES, SIN_PASSWORD_LOCAL, usuarioPublico, usuarioAdministrado, tienePasswordLocal };
