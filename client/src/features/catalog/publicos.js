// Públicos del catálogo: la categoría dice el tipo de prenda y el público para quién es.
// "unisex" aparece tanto en Mujer como en Hombre.
export const PUBLICOS = [
  { id: 'mujer', etiqueta: 'Mujer' },
  { id: 'hombre', etiqueta: 'Hombre' },
  { id: 'ninos', etiqueta: 'Niños' },
];

const ETIQUETAS = { mujer: 'Mujer', hombre: 'Hombre', ninos: 'Niños', unisex: 'Unisex' };

export function etiquetaPublico(publico) {
  return ETIQUETAS[publico] || '';
}

export function publicoValido(valor) {
  return PUBLICOS.some((p) => p.id === valor) ? valor : '';
}

export function correspondePublico(producto, publico) {
  if (!publico) return true;
  return producto.publico === publico || (producto.publico === 'unisex' && publico !== 'ninos');
}
