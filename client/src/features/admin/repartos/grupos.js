// Agrupa los pedidos por el día en que salen. `hoy` es la fecha de la tienda, que manda el servidor.
const GRUPOS = [
  { titulo: 'Para hoy', urgente: true, incluye: (pedido, hoy) => !pedido.fecha_entrega || pedido.fecha_entrega <= hoy },
  { titulo: 'Próxima jornada de reparto', urgente: false, incluye: (pedido, hoy) => pedido.fecha_entrega > hoy },
];

export const agruparPorDia = (pedidos, hoy) => GRUPOS
  .map(({ titulo, urgente, incluye }) => ({ titulo, urgente, pedidos: pedidos.filter((p) => incluye(p, hoy)) }))
  .filter((grupo) => grupo.pedidos.length);
