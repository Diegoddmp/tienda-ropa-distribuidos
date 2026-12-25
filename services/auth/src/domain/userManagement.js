// Reglas de la gestión de usuarios (sin Express ni SQL).
const { AppError, ROLES, esRolValido } = require('@tienda/shared');

const LIMITE_POR_DEFECTO = 20;
const LIMITE_MAXIMO = 100;
const PAGINA_MAXIMA = 100_000;
const LARGO_MAXIMO_BUSQUEDA = 100;

function validarRol(rol) {
    if (!esRolValido(rol)) throw new AppError(400, 'El rol indicado no existe');
    return rol;
}

// Un administrador no puede quitarse acceso a sí mismo por error.
function asegurarOtraCuenta(actorId, usuarioId) {
    if (Number(actorId) === Number(usuarioId)) {
        throw new AppError(409, 'No puede cambiar el rol ni el estado de su propia cuenta', {
            action: 'Pida el cambio a otro administrador.'
        });
    }
}

// Si el cambio deja a este usuario sin ser administrador activo, debe quedar al menos otro.
function asegurarOtroAdministrador({ usuario, rolNuevo, activoNuevo, administradoresActivos }) {
    const esAdminActivo = usuario.rol === ROLES.ADMIN && usuario.activo;
    const sigueSiendolo = rolNuevo === ROLES.ADMIN && activoNuevo;
    if (esAdminActivo && !sigueSiendolo && administradoresActivos <= 1) {
        throw new AppError(409, 'La tienda debe conservar al menos un administrador activo');
    }
}

function entero(valor, defecto, maximo, nombre) {
    if (valor === undefined || valor === '') return defecto;
    const numero = Number(valor);
    if (!/^\d+$/.test(String(valor)) || numero < 1 || numero > maximo) {
        throw new AppError(400, `El parámetro ${nombre} debe estar entre 1 y ${maximo}`);
    }
    return numero;
}

// Query string -> filtros validados.
function leerFiltros({ buscar, rol, activo, pagina, limite } = {}) {
    if (buscar !== undefined && (typeof buscar !== 'string' || buscar.length > LARGO_MAXIMO_BUSQUEDA)) {
        throw new AppError(400, 'La búsqueda admite hasta 100 caracteres');
    }
    if (activo !== undefined && activo !== '' && activo !== 'true' && activo !== 'false') {
        throw new AppError(400, 'El parámetro activo debe ser true o false');
    }
    return {
        buscar: buscar?.trim() || null,
        rol: rol ? validarRol(rol) : null,
        activo: activo ? activo === 'true' : null,
        pagina: entero(pagina, 1, PAGINA_MAXIMA, 'pagina'),
        limite: entero(limite, LIMITE_POR_DEFECTO, LIMITE_MAXIMO, 'limite')
    };
}

module.exports = { validarRol, asegurarOtraCuenta, asegurarOtroAdministrador, leerFiltros };
