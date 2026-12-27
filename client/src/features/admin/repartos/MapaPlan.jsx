// Vista previa de un reparto: tienda, casas numeradas en el orden óptimo y el camino más corto de cada tramo.
import { useEffect, useRef } from 'react';
import { crearMapa, crearMarcador, crearRuta, crearTienda, encuadrar } from '../../delivery/mapaBase';
import '../../delivery/Entrega.css';

export default function MapaPlan({ plan }) {
  const contenedor = useRef(null);
  const mapa = useRef(null);

  useEffect(() => {
    mapa.current = crearMapa(contenedor.current, plan.tienda);
    return () => { mapa.current.remove(); mapa.current = null; };
  }, [plan.tienda]);

  useEffect(() => {
    const capas = [crearTienda().setLatLng(plan.tienda)];
    const puntos = [plan.tienda];
    // Si el repartidor ya va en la calle, la ruta nueva empieza donde está ahora.
    if (plan.repartidor_en_calle) capas.push(crearMarcador('is-repartidor', '🛵', 'Dónde va el repartidor', 500).setLatLng(plan.desde));
    for (const { pedido_id: pedido, ruta } of plan.camino) {
      // El regreso a la tienda va punteado.
      capas.push(crearRuta(ruta, pedido ? {} : { opacity: 0.6, weight: 4, dashArray: '3 9' }));
      puntos.push(...ruta);
    }
    for (const parada of plan.paradas) {
      capas.push(crearMarcador(`is-parada ${parada.nueva && plan.repartidor_en_calle ? 'is-tuya' : ''}`, parada.orden, `Parada ${parada.orden}: pedido #${parada.pedido_id}, ${parada.nombre_cliente}`, 400)
        .bindTooltip(`${parada.orden}. #${parada.pedido_id} ${parada.nombre_cliente} · ${parada.llega_min} min`, { direction: 'top', offset: [0, -16] })
        .setLatLng(parada));
    }
    capas.forEach((capa) => capa.addTo(mapa.current));
    encuadrar(mapa.current, puntos);
    return () => capas.forEach((capa) => capa.remove());
  }, [plan]);

  return <div className="entrega-mapa repartos-plan__mapa" role="region" aria-label="Mapa de la ruta planificada"><div ref={contenedor} className="entrega-lienzo" /></div>;
}
