// Etiquetas del estado de pago (simulado), separado del estado de entrega del pedido.
export const ETIQUETAS_PAGO = {
  aprobado: 'Pagado',
  reembolsado: 'Reembolsado (simulado)',
  rechazado: 'Rechazado',
  pendiente: 'Pago en proceso',
  sin_pago: 'Sin pago registrado',
};

export function etiquetaPago(estado) {
  return ETIQUETAS_PAGO[estado] || ETIQUETAS_PAGO.sin_pago;
}
