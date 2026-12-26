// Piezas comunes de los mapas. Leaflet maneja su propio DOM: cada componente lo crea una vez.
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export function crearMapa(contenedor, centro = [0, 0]) {
  const mapa = L.map(contenedor, { scrollWheelZoom: false });
  mapa.setView(centro, 13);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(mapa);
  return mapa;
}

export function crearMarcador(clase, simbolo, titulo, zIndexOffset = 0) {
  const icon = L.divIcon({ className: '', iconSize: [38, 38], iconAnchor: [19, 19], html: `<span class="entrega-pin ${clase}">${simbolo}</span>` });
  return L.marker([0, 0], { icon, title: titulo, alt: titulo, keyboard: false, zIndexOffset });
}

// Local físico de la tienda: de aquí salen los repartidores y aquí vuelven.
export const crearTienda = () => crearMarcador('is-tienda', '🏬', 'Tienda Lunaria')
  .bindTooltip('Tienda Lunaria', { permanent: true, direction: 'bottom', offset: [0, 18] });

export const crearRuta = (puntos = [], estilo = {}) => L.polyline(puntos, { color: '#9d2951', weight: 5, opacity: 0.75, ...estilo });

export const encuadrar = (mapa, puntos) => mapa.fitBounds(L.latLngBounds(puntos), { padding: [40, 40], maxZoom: 15, animate: false });

export const alTocar = (mapa, manejar) => mapa.on('click', ({ latlng }) => manejar({ lat: latlng.lat, lng: latlng.wrap().lng }));

// Mueve algo varias veces por segundo; menos si la persona pidió reducir el movimiento.
export function animar(mover) {
  mover();
  const reloj = setInterval(mover, matchMedia('(prefers-reduced-motion: reduce)').matches ? 2000 : 100);
  return () => clearInterval(reloj);
}
