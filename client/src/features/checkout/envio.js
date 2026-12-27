// Datos de entrega que se piden al pagar. El servidor los vuelve a validar y decide el día.
// Por defecto, envío normal: el exprés se activa con un clic.
export const ENVIO_VACIO = { punto: null, direccion: '', referencia: '', telefono: '', tipo_envio: 'normal' };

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

const KM_POR_GRADO = 111.32;

// Igual que el servidor: la ruta va por cuadras (primero de lado, luego de frente).
export function kmPorCuadras(origen, destino) {
  const cos = Math.cos(((origen.lat + destino.lat) / 2) * Math.PI / 180);
  return (Math.abs(destino.lat - origen.lat) + Math.abs((destino.lng - origen.lng) * cos)) * KM_POR_GRADO;
}

export function kmEnLinea(origen, destino) {
  const cos = Math.cos(((origen.lat + destino.lat) / 2) * Math.PI / 180);
  return Math.hypot(destino.lat - origen.lat, (destino.lng - origen.lng) * cos) * KM_POR_GRADO;
}

/** Minutos que tarda en llegar: preparación + ruta a la velocidad del repartidor. */
export const minutosEstimados = (tienda, punto, { velocidad_kmh: velocidad, preparacion_min: preparacion }) => (
  preparacion + Math.ceil(kmPorCuadras(tienda, punto) / velocidad * 60)
);

/**
 * Las dos formas de envío, con lo que se promete en cada una según el horario que manda el servidor.
 * `estimado`: respuesta del servidor para el punto marcado (camino más corto por calles). Mientras no
 * llega, se usa una aproximación local por cuadras.
 */
export function opcionesDeEnvio({ horario, reparto, tienda }, punto, estimado = null) {
  if (!horario) return null;
  const fuera = estimado ? !estimado.en_cobertura : Boolean(punto && kmEnLinea(tienda, punto) > reparto.cobertura_km);
  const minutos = punto && !fuera && (estimado?.minutos ?? minutosEstimados(tienda, punto, reparto));
  const { expres, normal, jornada } = horario;
  // El exprés se promete solo si llega en menos de 1 hora; el servidor lo vuelve a comprobar.
  const lejos = Boolean(minutos && minutos > reparto.expres_max_min);
  return {
    fuera,
    aviso: fuera ? `Ese lugar está fuera de la zona de entrega: solo entregamos dentro de la ciudad, hasta ${reparto.cobertura_km} km de la tienda.` : '',
    opciones: [
      {
        valor: 'normal', nombre: 'Envío normal', precio: 'Gratis', disponible: true,
        titulo: `Llega ${normal.sale}`, detalle: `Sale ${normal.sale} en el reparto desde las ${jornada.desde}.`,
      },
      {
        valor: 'expres', nombre: 'Servicio exprés', precio: 'Gratis', disponible: expres.disponible && !lejos,
        motivo: expres.disponible ? 'Muy lejos' : 'Fuera de horario',
        titulo: minutos ? `Llega hoy en unos ${minutos} min` : 'Llega hoy en menos de 1 hora',
        detalle: !expres.disponible
          ? `Disponible de lunes a sábado, de ${expres.desde} a ${expres.hasta}.`
          : lejos ? `Tu casa queda a más de ${reparto.expres_max_min} min: elige envío normal.` : 'Sale apenas se prepare tu pedido.',
      },
    ],
  };
}
