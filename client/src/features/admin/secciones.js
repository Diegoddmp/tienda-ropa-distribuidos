// Ventanas del panel. Agregar una = agregar una entrada: las rutas, el menú y el control de
// acceso se generan a partir de esta tabla. `contar`: el número que se muestra en el menú.
import { PERMISOS } from '../auth/permisos';
import AdminResumen from './AdminResumen';
import AdminPedidos from './AdminPedidos';
import AdminPreparacion from './repartos/AdminPreparacion';
import AdminRepartos from './repartos/AdminRepartos';
import AdminRepartidores from './repartos/AdminRepartidores';
import AdminMensajes from './mensajes/AdminMensajes';
import AdminInventario from './AdminInventario';
import AdminCatalogo from './AdminCatalogo';
import AdminCategorias from './AdminCategorias';
import AdminUsuarios from './usuarios/AdminUsuarios';

const enEstado = (buscado) => ({ pedidos }) => pedidos.filter(({ estado }) => estado === buscado).length;

export const SECCIONES = [
  { ruta: '/admin', etiqueta: 'Resumen', permiso: PERMISOS.PANEL_ACCEDER, Pagina: AdminResumen },
  { ruta: '/admin/preparacion', etiqueta: 'Por preparar', permiso: PERMISOS.PEDIDOS_DESPACHAR, Pagina: AdminPreparacion, contar: enEstado('pendiente') },
  { ruta: '/admin/repartos', etiqueta: 'Repartos', permiso: PERMISOS.PEDIDOS_DESPACHAR, Pagina: AdminRepartos, contar: enEstado('preparando') },
  { ruta: '/admin/mensajes', etiqueta: 'Mensajes', permiso: PERMISOS.PEDIDOS_DESPACHAR, Pagina: AdminMensajes, contar: ({ conversaciones }) => conversaciones.filter((c) => c.sin_leer).length },
  { ruta: '/admin/repartidores', etiqueta: 'Repartidores', permiso: PERMISOS.PEDIDOS_DESPACHAR, Pagina: AdminRepartidores },
  { ruta: '/admin/pedidos', etiqueta: 'Todos los pedidos', permiso: PERMISOS.PEDIDOS_VER_TODOS, Pagina: AdminPedidos },
  { ruta: '/admin/stock', etiqueta: 'Stock', permiso: PERMISOS.INVENTARIO_AJUSTAR, Pagina: AdminInventario },
  { ruta: '/admin/productos', etiqueta: 'Productos', permiso: PERMISOS.CATALOGO_GESTIONAR, Pagina: AdminCatalogo },
  { ruta: '/admin/categorias', etiqueta: 'Categorías', permiso: PERMISOS.CATALOGO_GESTIONAR, Pagina: AdminCategorias },
  { ruta: '/admin/usuarios', etiqueta: 'Usuarios y roles', permiso: PERMISOS.USUARIOS_GESTIONAR, Pagina: AdminUsuarios },
];
