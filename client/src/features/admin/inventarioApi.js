// Endpoints de inventario usados por el panel de administración.
import { apiFetch } from '../../shared/api/api';

export const listarInventario = () => apiFetch('/api/inventario');

export const ajustarStockVariante = (varianteId, cuerpo) => apiFetch(`/api/inventario/variante/${varianteId}`, {
  method: 'PATCH',
  body: cuerpo,
});
