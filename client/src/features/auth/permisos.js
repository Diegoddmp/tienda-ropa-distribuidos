// Permisos que la interfaz consulta. Los concede Auth al iniciar sesión (campo `permisos`) y los
// valida cada servicio; aquí solo deciden qué se muestra. Los valores deben coincidir con
// packages/shared/src/security/permissions.js (lo comprueba client/test/permisos.test.js).
export const PERMISOS = Object.freeze({
  PANEL_ACCEDER: 'panel:acceder',
  PEDIDOS_VER_TODOS: 'pedidos:ver-todos',
  PEDIDOS_DESPACHAR: 'pedidos:despachar',
  PEDIDOS_ENTREGAR: 'pedidos:entregar',
  PEDIDOS_CANCELAR: 'pedidos:cancelar',
  INVENTARIO_AJUSTAR: 'inventario:ajustar',
  CATALOGO_GESTIONAR: 'catalogo:gestionar',
  USUARIOS_GESTIONAR: 'usuarios:gestionar',
});

const ETIQUETAS_ROL = {
  administrador: 'Administrador', cliente: 'Cliente',
};

// Un rol nuevo del backend se muestra con su nombre aunque no tenga etiqueta.
export const etiquetaRol = (rol) => ETIQUETAS_ROL[rol] ?? rol;
