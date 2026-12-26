// Un color por repartidor: el mismo en su camino del mapa y en su lista de paradas.
const COLORES = ['#9d2951', '#1f5f99', '#2f7a4d', '#a85a08', '#6b4aa0'];

export const colorDe = (repartidores, id) => COLORES[repartidores.findIndex((r) => r.id === id) % COLORES.length];
