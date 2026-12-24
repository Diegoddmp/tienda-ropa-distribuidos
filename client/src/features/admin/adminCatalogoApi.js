// Endpoints de administración del catálogo (categorías, productos y variantes).
import { apiFetch } from '../../shared/api/api';

export const listarCategorias = (signal) => apiFetch('/api/categorias', { signal });

export const listarProductosAdministracion = (signal) => apiFetch('/api/productos/administracion', { signal });

// Crea, actualiza o elimina/desactiva según la operación del diálogo.
export function guardarElementoCatalogo({ tipo, elemento, producto, eliminar }, datos) {
  const base = tipo === 'categoría' ? '/api/categorias' :
    tipo === 'producto' ? '/api/productos' : '/api/productos/' + producto.id + '/variantes';
  const ruta = elemento ? base + '/' + elemento.id : base;
  const metodo = eliminar ? 'DELETE' : elemento ? 'PUT' : 'POST';
  return apiFetch(ruta, { method: metodo, body: datos });
}
