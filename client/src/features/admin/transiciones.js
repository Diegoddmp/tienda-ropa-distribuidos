import { PERMISOS } from '../auth/permisos.js';

// Mismas transiciones y permisos que valida Sales: solo se ofrecen los cambios permitidos.
// «enviado» no está: un pedido sale con un repartidor desde la ventana Repartos.
const TRANSICIONES = {
  pendiente: ['preparando', 'cancelado'],
  preparando: ['cancelado'],
  enviado: ['entregado'],
  entregado: [],
  cancelado: [],
};
const PERMISO_POR_ESTADO = {
  preparando: PERMISOS.PEDIDOS_DESPACHAR,
  entregado: PERMISOS.PEDIDOS_ENTREGAR,
  cancelado: PERMISOS.PEDIDOS_CANCELAR,
};
export const ETIQUETAS_ESTADO = {
  pendiente: 'Por preparar', preparando: 'Preparado', enviado: 'Enviado', entregado: 'Entregado', cancelado: 'Cancelado',
};

export const esEstadoFinal = (estado) => !TRANSICIONES[estado]?.length;

export const siguientesEstados = (estado, puede) =>
  (TRANSICIONES[estado] ?? []).filter((siguiente) => puede(PERMISO_POR_ESTADO[siguiente]));
