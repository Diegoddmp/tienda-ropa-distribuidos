// Mapa para marcar un lugar: se toca y queda el punto exacto. Lo usa la página de pago.
import { useEffect, useRef } from 'react';
import { alTocar, crearMapa, crearMarcador, crearTienda, encuadrar } from './mapaBase';
import './Entrega.css';

export default function MapaPunto({ tienda, punto, alElegir }) {
  const contenedor = useRef(null);
  const capas = useRef(null);
  const elegir = useRef(alElegir);
  // Punto que vino de un toque: ahí no se mueve la vista. Si vino del buscador o del GPS, se acerca a la casa.
  const tocado = useRef(null);
  useEffect(() => { elegir.current = alElegir; }, [alElegir]);

  useEffect(() => {
    const mapa = crearMapa(contenedor.current, tienda);
    alTocar(mapa, (nuevo) => { tocado.current = nuevo; elegir.current(nuevo); });
    crearTienda().setLatLng(tienda).addTo(mapa);
    capas.current = { mapa, casa: crearMarcador('is-destino', '🏠', 'Lugar de entrega', 500) };
    return () => { mapa.remove(); capas.current = null; };
  }, [tienda]);

  useEffect(() => {
    if (!punto) return;
    const { mapa, casa } = capas.current;
    casa.setLatLng(punto).addTo(mapa);
    if (punto !== tocado.current) mapa.setView(punto, 17, { animate: false });
    else if (!mapa.getBounds().contains(punto)) encuadrar(mapa, [tienda, punto]);
  }, [tienda, punto]);

  return <div className="entrega-mapa is-eligiendo" role="region" aria-label="Mapa: toca dónde quieres recibir tu pedido"><div ref={contenedor} className="entrega-lienzo" /></div>;
}
