// Endpoints públicos del catálogo (no envían token de sesión).
import { publicFetch } from '../../shared/api/api';

export const obtenerProductos = () => publicFetch('/api/productos');

export const obtenerProducto = (id) => publicFetch(`/api/productos/${id}`);

export const obtenerInventarioProducto = (id) => publicFetch(`/api/inventario/producto/${id}`);
