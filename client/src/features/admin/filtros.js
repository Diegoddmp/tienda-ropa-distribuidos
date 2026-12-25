// Búsqueda sin distinguir mayúsculas ni tildes.
const normalizar = (texto) => String(texto ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function contiene(busqueda, ...campos) {
  const texto = normalizar(campos.join(' '));
  return normalizar(busqueda).split(/\s+/).every((palabra) => texto.includes(palabra));
}
