// Direcciones ↔ puntos del mapa con Nominatim (el buscador de OpenStreetMap, el mismo que dibuja el mapa).
// Su norma de uso pide pocas consultas: solo se busca cuando la persona lo pide o toca el mapa.
const NOMINATIM = 'https://nominatim.openstreetmap.org';
// Rectángulo de Quito urbano (oeste, norte, este, sur): no propone calles de otras ciudades con el mismo nombre.
const QUITO = '-78.62,-0.05,-78.36,-0.38';

async function consultar(ruta, parametros, señal) {
  const url = `${NOMINATIM}/${ruta}?${new URLSearchParams({ format: 'jsonv2', addressdetails: '1', 'accept-language': 'es', ...parametros })}`;
  const respuesta = await fetch(url, { signal: señal, headers: { Accept: 'application/json' } });
  if (!respuesta.ok) throw new Error('El buscador de direcciones no respondió. Marca el lugar tocando el mapa.');
  return respuesta.json();
}

/** «Av. Amazonas N24-03, La Mariscal»: calle con número y barrio, sin país ni código postal. */
export function nombreCorto({ address: a = {}, name, display_name: completo = '' } = {}) {
  const calle = [a.road ?? a.pedestrian ?? a.footway ?? name, a.house_number].filter(Boolean).join(' ');
  const barrio = a.neighbourhood ?? a.suburb ?? a.quarter ?? a.city_district;
  const texto = [calle, barrio].filter(Boolean).join(', ');
  return texto || completo.split(',').slice(0, 2).join(',').trim();
}

/** Lugares de Quito que coinciden con lo escrito (hasta 5). */
export async function buscarDireccion(texto, señal) {
  const lugares = await consultar('search', { q: texto, countrycodes: 'ec', viewbox: QUITO, bounded: '1', limit: '5' }, señal);
  return lugares.map((lugar) => ({ lat: Number(lugar.lat), lng: Number(lugar.lon), nombre: nombreCorto(lugar), detalle: lugar.display_name }));
}

/** Nombre de la calle y el barrio del punto marcado. */
export async function nombreDelPunto({ lat, lng }, señal) {
  const lugar = await consultar('reverse', { lat: String(lat), lon: String(lng), zoom: '18' }, señal);
  return lugar?.error ? '' : nombreCorto(lugar);
}
