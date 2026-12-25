// Ventanas del panel. Agregar una = agregar una entrada: las rutas, el menú y el control de
// acceso se generan a partir de esta tabla.
import { PERMISOS } from '../auth/permisos';
import AdminResumen from './AdminResumen';
import AdminPedidos from './AdminPedidos';
import AdminRepartos from './repartos/AdminRepartos';
import AdminRepartidores from './repartos/AdminRepartidores';
import AdminInventario from './AdminInventario';
import AdminCatalogo from './AdminCatalogo';
import AdminCategorias from './AdminCategorias';
import AdminUsuarios from './usuarios/AdminUsuarios';

export const SECCIONES = [
  { ruta: '/admin', etiqueta: 'Resumen', permiso: PERMISOS.PANEL_ACCEDER, Pagina: AdminResumen },
  { ruta: '/admin/pedidos', etiqueta: 'Pedidos', permiso: PERMISOS.PEDIDOS_VER_TODOS, Pagina: AdminPedidos },
  { ruta: '/admin/repartos', etiqueta: 'Repartos', permiso: PERMISOS.PEDIDOS_DESPACHAR, Pagina: AdminRepartos },
  { ruta: '/admin/repartidores', etiqueta: 'Repartidores', permiso: PERMISOS.PEDIDOS_DESPACHAR, Pagina: AdminRepartidores },
  { ruta: '/admin/stock', etiqueta: 'Stock', permiso: PERMISOS.INVENTARIO_AJUSTAR, Pagina: AdminInventario },
  { ruta: '/admin/productos', etiqueta: 'Productos', permiso: PERMISOS.CATALOGO_GESTIONAR, Pagina: AdminCatalogo },
  { ruta: '/admin/categorias', etiqueta: 'Categorías', permiso: PERMISOS.CATALOGO_GESTIONAR, Pagina: AdminCategorias },
  { ruta: '/admin/usuarios', etiqueta: 'Usuarios y roles', permiso: PERMISOS.USUARIOS_GESTIONAR, Pagina: AdminUsuarios },
];
