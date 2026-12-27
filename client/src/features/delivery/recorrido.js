// Posición del repartidor entre dos respuestas del servidor. El servidor manda la ruta y los segundos
// transcurridos; el navegador solo sigue contando desde ahí, sin depender de la hora del equipo.
const distancia = (a, b) => Math.hypot(b.lat - a.lat, (b.lng - a.lng) * Math.cos(a.lat * Math.PI / 180));

export function segundosTranscurridos(entrega, ahora) {
  const extra = entrega.estado === 'enviado' ? (ahora - entrega.recibidaEn) / 1000 : 0;
  return Math.min(entrega.duracion_segundos, entrega.transcurrido_segundos + extra);
}

// Tramo que recorre el repartidor ahora: el de este cliente o, si atiende a otro antes, el de ese otro.
export function tramoEnCurso(entrega) {
  if (entrega.ruta?.length) return { ruta: entrega.ruta, duracion_segundos: entrega.duracion_segundos, transcurrido_segundos: entrega.transcurrido_segundos };
  return entrega.viaje?.tramo_actual ?? null;
}

export function posicionDelRepartidor(entrega, ahora) {
  const tramo = tramoEnCurso(entrega);
  if (!tramo || !tramo.ruta.length) return null;
  const extra = entrega.estado === 'enviado' ? (ahora - entrega.recibidaEn) / 1000 : 0;
  const pasado = Math.min(tramo.duracion_segundos, tramo.transcurrido_segundos + extra);
  return posicionEn(tramo.ruta, tramo.duracion_segundos ? pasado / tramo.duracion_segundos : 1);
}

export const segundosRestantes = (entrega, ahora) => entrega.duracion_segundos - segundosTranscurridos(entrega, ahora);

// Separa la ruta en lo recorrido y lo que falta; el punto de corte es donde va el repartidor.
export function partirRuta(ruta, avance) {
  const largos = ruta.slice(1).map((punto, i) => distancia(ruta[i], punto));
  let falta = largos.reduce((a, b) => a + b, 0) * Math.min(1, Math.max(0, avance));
  for (let i = 0; i < largos.length; i++) {
    if (largos[i] > 0 && falta <= largos[i]) {
      const f = falta / largos[i];
      const punto = { lat: ruta[i].lat + (ruta[i + 1].lat - ruta[i].lat) * f, lng: ruta[i].lng + (ruta[i + 1].lng - ruta[i].lng) * f };
      return { hecho: [...ruta.slice(0, i + 1), punto], falta: [punto, ...ruta.slice(i + 1)] };
    }
    falta -= largos[i];
  }
  return { hecho: ruta, falta: ruta.slice(-1) };
}

export const posicionEn = (ruta, avance) => partirRuta(ruta, avance).hecho.at(-1);

export function textoRestante(segundos) {
  const s = Math.max(0, Math.ceil(segundos));
  return s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
}
