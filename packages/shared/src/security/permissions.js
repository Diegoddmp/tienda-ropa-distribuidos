// Control de acceso basado en roles (RBAC). ÚNICA fuente de la verdad: rol → permisos.
// Los servicios preguntan por un PERMISO ("¿puede ajustar inventario?"), nunca por un rol.
// Así, crear un rol o cambiar lo que puede hacer se resuelve solo en esta tabla
// (principio abierto/cerrado) y no obliga a modificar rutas ni casos de uso.

const ROLES = Object.freeze({
    ADMIN: 'administrador',
    CLIENTE: 'cliente'
});

const PERMISOS = Object.freeze({
    PANEL_ACCEDER: 'panel:acceder',
    PEDIDOS_VER_TODOS: 'pedidos:ver-todos',
    PEDIDOS_DESPACHAR: 'pedidos:despachar',   // pasar a preparando o enviado
    PEDIDOS_ENTREGAR: 'pedidos:entregar',
    PEDIDOS_CANCELAR: 'pedidos:cancelar',     // cancelar pedidos de cualquier cliente
    PAGOS_VER_TODOS: 'pagos:ver-todos',
    INVENTARIO_AJUSTAR: 'inventario:ajustar',
    CATALOGO_GESTIONAR: 'catalogo:gestionar',
    USUARIOS_GESTIONAR: 'usuarios:gestionar',
    LOGS_VER: 'logs:ver'
});

const PERMISOS_POR_ROL = Object.freeze({
    [ROLES.ADMIN]: Object.freeze(Object.values(PERMISOS)),
    // Comprar y ver lo propio no requiere permiso: basta con tener sesión.
    [ROLES.CLIENTE]: Object.freeze([])
});

function esRolValido(rol) {
    return typeof rol === 'string' && Object.hasOwn(PERMISOS_POR_ROL, rol);
}

// Un rol desconocido no tiene permisos (se niega por defecto).
function permisosDeRol(rol) {
    return esRolValido(rol) ? [...PERMISOS_POR_ROL[rol]] : [];
}

function tienePermiso(usuario, permiso) {
    return esRolValido(usuario?.rol) && PERMISOS_POR_ROL[usuario.rol].includes(permiso);
}

module.exports = { ROLES, PERMISOS, esRolValido, permisosDeRol, tienePermiso };
