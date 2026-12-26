// Mapa de la administración: el camino completo de cada repartidor (tienda, paradas numeradas y regreso) y por dónde va.
import { useEffect, useRef } from 'react';
import { animar, crearMapa, crearMarcador, crearRuta, crearTienda, encuadrar } from '../../delivery/mapaBase';
import { partirRuta, segundosTranscurridos } from '../../delivery/recorrido';
import { colorDe } from './colores';
import '../../delivery/Entrega.css';

const ESTILOS = { hecho: { opacity: 0.3 }, pendiente: { opacity: 0.7, weight: 4, dashArray: '3 9' } };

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

    for (const { id, nombre, viaje } of panel.repartidores) {
      if (!viaje?.tramo) continue;
      const tramo = { ...viaje.tramo, estado: 'enviado', recibidaEn: panel.recibidaEn };
      const moto = crearMarcador('is-repartidor', '🛵', nombre, 500).bindTooltip(nombre, { permanent: true, direction: 'top', offset: [0, -18] });
      const color = colorDe(panel.repartidores, id);
      const recorrido = crearRuta([], { color, ...ESTILOS.hecho });
      const porRecorrer = crearRuta([], { color });
      movimientos.push(() => {
        const { hecho, falta } = partirRuta(tramo.ruta, segundosTranscurridos(tramo, performance.now()) / tramo.duracion_segundos);
        recorrido.setLatLngs(hecho);
        porRecorrer.setLatLngs(falta);
        moto.setLatLng(falta[0]);
      });
      for (const { estado: avance, ruta } of viaje.camino) {
        if (avance !== 'actual') capas.push(crearRuta(ruta, { color, ...ESTILOS[avance] }));
        puntos.push(...ruta);
      }
      capas.push(recorrido, porRecorrer, moto);
      viaje.paradas.forEach((parada, i) => {
        const entregado = parada.estado === 'entregado';
        capas.push(crearMarcador(entregado ? 'is-entregado' : 'is-parada', entregado ? '✓' : i + 1,
          `Parada ${i + 1}, pedido #${parada.pedido_id}: ${parada.cliente}${entregado ? ' (entregado)' : ''}`).setLatLng(parada.destino));
        puntos.push(parada.destino);
      });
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
