import { Suspense, lazy, useMemo } from 'react';
import { Link } from 'react-router-dom';
import ViajeEnVivo from '../repartos/ViajeEnVivo';
import { colorDe } from '../repartos/colores';
import { agruparPorDia } from '../repartos/grupos';
import { useRepartos } from '../repartos/useRepartos';
import { useTranscurrido } from '../repartos/useTranscurrido';
import '../repartos/Repartos.css';

const MapaRepartos = lazy(() => import('../repartos/MapaRepartos'));

function EnLaCalle({ panel, pedidoId }) {
  const [repartidor] = panel.repartidores;
  const transcurrido = useTranscurrido(panel.recibidaEn);
  const parada = repartidor.viaje.paradas.findIndex((p) => p.pedido_id === pedidoId) + 1;
  return (
    <>
      <p className="mensajes-parada">Este cliente es la parada <strong>{parada} de {repartidor.viaje.paradas.length}</strong>.</p>
      <Suspense fallback={<p className="repartos-vacio">Cargando el mapa…</p>}><MapaRepartos panel={panel} /></Suspense>
      <ul className="repartos-viajes"><ViajeEnVivo repartidor={repartidor} transcurrido={transcurrido} color={colorDe(panel.repartidores, repartidor.id)} /></ul>
    </>
  );
}

function enLaTienda(panel, pedidoId) {
  const buscar = (lista) => agruparPorDia(lista.filter((p) => Number(p.id) === pedidoId), panel.hoy)[0]?.titulo.toLowerCase();
  const porPreparar = buscar(panel.por_preparar);
  if (porPreparar) return <>Está en la tienda, <strong>por preparar</strong>, {porPreparar}. <Link to="/admin/preparacion">Ir a prepararlo</Link></>;
  const porEnviar = buscar(panel.por_despachar);
  if (porEnviar) return <>Está en la tienda, <strong>preparado</strong>, {porEnviar}. <Link to={`/admin/repartos?pedido=${pedidoId}`}>Ir a Repartos</Link></>;
  return 'Este pedido ya terminó: se entregó o se canceló.';
}

// Lo que la tienda necesita saber para responder: dónde está el pedido y por dónde va quien lo lleva.
export default function SituacionPedido({ pedidoId }) {
  const { panel, error } = useRepartos();
  const suViaje = useMemo(() => {
    const repartidor = panel?.repartidores.find((r) => r.viaje?.paradas.some((p) => p.pedido_id === pedidoId && p.estado === 'enviado'));
    return repartidor && { ...panel, repartidores: [repartidor] };
  }, [panel, pedidoId]);

  return (
    <section className="admin-panel__section mensajes-situacion" aria-labelledby="mensajes-situacion">
      <div className="admin-panel__section-header"><div><h2 className="admin-panel__section-title" id="mensajes-situacion">Pedido #{pedidoId}</h2><p><Link to={`/admin/pedidos/${pedidoId}`}>Ver el pedido completo</Link></p></div></div>
      {error && <p className="repartos-error" role="alert">{error}</p>}
      {suViaje ? <EnLaCalle panel={suViaje} pedidoId={pedidoId} /> : panel && <p className="mensajes-parada">{enLaTienda(panel, pedidoId)}</p>}
    </section>
  );
}
