// Mapa de la entrega de un pedido: se crea una vez y se actualiza por referencias.
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { alTocar, animar, crearMapa, crearMarcador, crearRuta, crearTienda, encuadrar } from './mapaBase';
import { posicionDelRepartidor } from './recorrido';

// Cómo se ve cada tramo del viaje del repartidor (todos van por calles, calculados con Dijkstra).
function estiloTramo({ tuyo, regreso, estado }) {
  if (estado === 'hecho') return { color: '#8a8a8a', weight: 4, opacity: 0.45 };
  if (regreso) return { color: '#6b6b6b', weight: 3, opacity: 0.6, dashArray: '6 8' };
  const base = tuyo ? { color: '#9d2951', weight: 6, opacity: 0.9 } : { color: '#c98aa2', weight: 4, opacity: 0.8 };
  return estado === 'pendiente' ? { ...base, dashArray: '10 8' } : base;
}

function marcaParada(p) {
  const titulo = p.tuya ? 'Tu entrega' : `Entrega ${p.orden} (otro cliente)`;
  const clase = `is-parada ${p.tuya ? 'is-tuya' : ''} ${p.entregada ? 'is-entregada' : ''} ${p.actual ? 'is-actual' : ''}`;
  const simbolo = p.entregada ? '✓' : (p.tuya ? '🏠' : String(p.orden));
  const llega = p.llega_en_segundos != null ? ` · llega en ~${Math.max(1, Math.ceil(p.llega_en_segundos / 60))} min` : '';
  return crearMarcador(clase, simbolo, titulo, p.tuya ? 300 : 100)
    .setLatLng(p)
    .bindTooltip(`${p.orden}. ${p.tuya ? 'Tu casa' : 'Otra entrega'}${p.entregada ? ' · entregado' : llega}`, { direction: 'top', offset: [0, -16] });
}

export default function MapaEntrega({ entrega, eligiendo, punto, alElegir }) {
  const contenedor = useRef(null);
  const capas = useRef(null);
  const elegir = useRef(alElegir);
  useEffect(() => { elegir.current = alElegir; }, [alElegir]);

  useEffect(() => {
    const mapa = crearMapa(contenedor.current);
    alTocar(mapa, (punto) => elegir.current?.(punto));
    capas.current = {
      mapa,
      viaje: L.layerGroup().addTo(mapa),
      ruta: crearRuta().addTo(mapa),
      tienda: crearTienda().addTo(mapa),
      destino: crearMarcador('is-destino', '🏠', 'Lugar de entrega').addTo(mapa),
      repartidor: crearMarcador('is-repartidor', '🛵', 'Repartidor', 500),
      nuevo: crearMarcador('is-nuevo', '📍', 'Nuevo lugar', 900),
    };
    return () => { mapa.remove(); capas.current = null; };
  }, []);

  useEffect(() => {
    const { mapa, viaje, ruta, tienda, destino, repartidor } = capas.current;
    tienda.setLatLng(entrega.tienda);
    viaje.clearLayers();
    const recorrido = entrega.viaje;
    if (recorrido) {
      // Todo el viaje: lo hecho, lo que va haciendo y lo que falta, más las paradas numeradas.
      for (const tramo of recorrido.camino) crearRuta(tramo.ruta, estiloTramo(tramo)).addTo(viaje);
      for (const p of recorrido.paradas) marcaParada(p).addTo(viaje);
      ruta.setLatLngs([]);
      destino.remove();
      encuadrar(mapa, [entrega.tienda, ...recorrido.camino.flatMap((t) => t.ruta), ...recorrido.paradas]);
    } else {
      ruta.setLatLngs(entrega.ruta);
      destino.setLatLng(entrega.destino).addTo(mapa);
      encuadrar(mapa, [...entrega.ruta, entrega.tienda, entrega.destino]);
    }

    // Sin salir de la tienda no hay a quién seguir.
    if (!['enviado', 'entregado'].includes(entrega.estado) || !posicionDelRepartidor(entrega, performance.now())) { repartidor.remove(); return undefined; }
    const mover = () => repartidor.setLatLng(posicionDelRepartidor(entrega, performance.now()));
    mover();
    repartidor.addTo(mapa);
    return entrega.estado === 'enviado' ? animar(mover) : undefined;
  }, [entrega]);

  useEffect(() => {
    const { mapa, nuevo } = capas.current;
    if (!punto) { nuevo.remove(); return; }
    nuevo.setLatLng(punto).addTo(mapa);
    if (!mapa.getBounds().contains(punto)) mapa.panTo(punto);
  }, [punto]);

  // Leaflet agrega clases a su elemento: el que cambia de clase con React es el de afuera.
  return (
    <div className={`entrega-mapa ${eligiendo ? 'is-eligiendo' : ''}`} role="region" aria-label="Mapa con la ruta del repartidor">
      <div ref={contenedor} className="entrega-lienzo" />
    </div>
  );
}
