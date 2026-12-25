// Datos de entrega que se piden al pagar. El servidor los vuelve a validar.
export const TIPOS_ENVIO = [
  { valor: 'hoy', etiqueta: 'Hoy', detalle: 'Urgente: sale en el reparto de hoy' },
  { valor: 'manana', etiqueta: 'Mañana', detalle: 'Sale en el reparto del día siguiente' },
];

export const ENVIO_VACIO = { punto: null, direccion: '', referencia: '', telefono: '', tipo_envio: 'hoy' };

export function validarEnvio({ punto, direccion, telefono }) {
  const errores = {};
  if (!punto) errores.punto = 'Toca el mapa para marcar tu casa.';
  if (direccion.trim().length < 5) errores.direccion = 'Escribe tu dirección.';
  if (!/^\+?[\d\s-]{7,20}$/.test(telefono.trim())) errores.telefono = 'Escribe un teléfono válido.';
  return errores;
}

export const cuerpoEnvio = ({ punto, direccion, referencia, telefono, tipo_envio }) => ({
  ...punto, direccion: direccion.trim(), referencia: referencia.trim(), telefono: telefono.trim(), tipo_envio,
});
