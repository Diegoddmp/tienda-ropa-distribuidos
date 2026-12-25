// Mapa de la administración: todos los repartidores en la calle, sus paradas y su regreso a la tienda.
import { useEffect, useRef } from 'react';
import { animar, crearMapa, crearMarcador, crearRuta, crearTienda, encuadrar } from '../../delivery/mapaBase';
import { posicionEn, segundosTranscurridos } from '../../delivery/recorrido';
import '../../delivery/Entrega.css';

export default function MapaRepartos({ panel }) {
  const contenedor = useRef(null);
  const estado = useRef(null);

  useEffect(() => {
    estado.current = { mapa: crearMapa(contenedor.current), encuadre: '' };
    return () => { estado.current.mapa.remove(); estado.current = null; };
  }, []);

  useEffect(() => {
    const { mapa } = estado.current;
    const capas = [crearTienda().setLatLng(panel.tienda)];
    const puntos = [panel.tienda];
    const movimientos = [];

    for (const { nombre, viaje } of panel.repartidores) {
      if (!viaje?.tramo) continue;
      const tramo = { ...viaje.tramo, estado: 'enviado', recibidaEn: panel.recibidaEn };
      const moto = crearMarcador('is-repartidor', '🛵', nombre, 500).bindTooltip(nombre, { permanent: true, direction: 'top', offset: [0, -18] });
      movimientos.push(() => moto.setLatLng(posicionEn(tramo.ruta, segundosTranscurridos(tramo, performance.now()) / tramo.duracion_segundos)));
      capas.push(crearRuta(tramo.ruta), moto);
      puntos.push(...tramo.ruta);
      for (const parada of viaje.paradas.filter((p) => p.estado === 'enviado')) {
        capas.push(crearMarcador('is-destino', '🏠', `Pedido #${parada.pedido_id}: ${parada.cliente}`).setLatLng(parada.destino));
        puntos.push(parada.destino);
      }
    }
    const mover = () => movimientos.forEach((m) => m());
    mover();
    capas.forEach((capa) => capa.addTo(mapa));

    // Solo se vuelve a encuadrar si cambió lo que hay en la calle, para respetar el zoom de quien mira.
    const encuadre = JSON.stringify(puntos);
    if (encuadre !== estado.current.encuadre) {
      estado.current.encuadre = encuadre;
      encuadrar(mapa, puntos);
    }
    const parar = movimientos.length ? animar(mover) : null;
    return () => { parar?.(); capas.forEach((capa) => capa.remove()); };
  }, [panel]);

  return <div className="entrega-mapa" role="region" aria-label="Mapa de los repartidores"><div ref={contenedor} className="entrega-lienzo" /></div>;
}
