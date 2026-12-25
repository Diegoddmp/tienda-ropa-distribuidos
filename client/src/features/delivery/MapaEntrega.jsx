// Mapa de la entrega de un pedido: se crea una vez y se actualiza por referencias.
import { useEffect, useRef } from 'react';
import { alTocar, animar, crearMapa, crearMarcador, crearRuta, crearTienda, encuadrar } from './mapaBase';
import { posicionEn, segundosTranscurridos } from './recorrido';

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
      ruta: crearRuta().addTo(mapa),
      tienda: crearTienda().addTo(mapa),
      destino: crearMarcador('is-destino', '🏠', 'Lugar de entrega').addTo(mapa),
      repartidor: crearMarcador('is-repartidor', '🛵', 'Tu pedido', 500),
      nuevo: crearMarcador('is-nuevo', '📍', 'Nuevo lugar', 900),
    };
    return () => { mapa.remove(); capas.current = null; };
  }, []);

  useEffect(() => {
    const { mapa, ruta, tienda, destino, repartidor } = capas.current;
    ruta.setLatLngs(entrega.ruta);
    tienda.setLatLng(entrega.tienda);
    destino.setLatLng(entrega.destino);
    encuadrar(mapa, [...entrega.ruta, entrega.tienda, entrega.destino]);

    // Sin ruta (atiende a otros clientes) o sin salir de la tienda no hay a quién seguir.
    if (!entrega.ruta.length || !['enviado', 'entregado'].includes(entrega.estado)) { repartidor.remove(); return undefined; }
    const mover = () => repartidor.setLatLng(
      posicionEn(entrega.ruta, segundosTranscurridos(entrega, performance.now()) / entrega.duracion_segundos),
    );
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
    <div className={`entrega-mapa ${eligiendo ? 'is-eligiendo' : ''}`} role="region" aria-label="Mapa con la ruta del pedido">
      <div ref={contenedor} className="entrega-lienzo" />
    </div>
  );
}
