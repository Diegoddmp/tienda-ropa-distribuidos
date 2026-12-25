// Públicos del catálogo: la categoría dice el tipo de prenda y el público para quién es.
// "unisex" aparece tanto en Mujer como en Hombre.
export const PUBLICOS = [
  { id: 'mujer', etiqueta: 'Mujer' },
  { id: 'hombre', etiqueta: 'Hombre' },
  { id: 'ninos', etiqueta: 'Niños' },
];

// Foto y textos de la portada según el público elegido; sin público se usa la general.
const PORTADA_GENERAL = {
  foto: '/lunaria-editorial.jpg', alt: 'Mujer con chaqueta rosa frambuesa sobre un fondo lila',
  titulo: ['Esenciales con', 'carácter.'], texto: 'Prendas versátiles para vestir a tu manera, todos los días.',
};
const PORTADAS = {
  mujer: { ...PORTADA_GENERAL, titulo: ['Mujer, a tu', 'manera.'], texto: 'Vestidos, blusas y básicos para cada momento de tu día.' },
  hombre: {
    foto: '/portada-hombre.jpg', alt: 'Chaqueta de cuero, suéter nórdico y botas burdeos sobre un fondo lila',
    titulo: ['Hombre, con', 'estilo.'], texto: 'Chaquetas, camisas y calzado que combinan con todo.',
  },
  ninos: {
    foto: '/portada-ninos.jpg', alt: 'Vestido celeste y camisa a cuadros infantiles sobre un fondo rosa',
    titulo: ['Niños, listos para', 'jugar.'], texto: 'Ropa cómoda y resistente para los más pequeños.',
  },
};
export const FOTOS_PORTADA = [...new Set([PORTADA_GENERAL, ...Object.values(PORTADAS)].map((p) => p.foto))];

export function portadaDe(publico) {
  return PORTADAS[publico] ?? PORTADA_GENERAL;
}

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
