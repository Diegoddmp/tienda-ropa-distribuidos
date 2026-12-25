import { Suspense, lazy, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { textoRestante } from '../../delivery/recorrido';
import NuevoReparto from './NuevoReparto';
import { ESTADOS_REPARTIDOR } from './estados';
import { useRepartos } from './useRepartos';
import './Repartos.css';

const MapaRepartos = lazy(() => import('./MapaRepartos'));

function useTranscurrido(desde) {
  const [ahora, setAhora] = useState(() => performance.now());
  useEffect(() => {
    const reloj = setInterval(() => setAhora(performance.now()), 1000);
    return () => clearInterval(reloj);
  }, []);
  return Math.max(0, ahora - desde) / 1000;
}

function textoParada(parada, transcurrido) {
  if (parada.estado === 'entregado') return 'Entregado';
  const falta = parada.llega_en_segundos - transcurrido;
  return parada.en_puerta || falta <= 0 ? 'En la puerta' : `Llega en ${textoRestante(falta)}`;
}

function Viajes({ panel }) {
  const transcurrido = useTranscurrido(panel.recibidaEn);
  const enCalle = panel.repartidores.filter((r) => r.viaje);
  if (!enCalle.length) return <p className="repartos-vacio">Todos los repartidores están en la tienda.</p>;
  return (
    <ul className="repartos-viajes">
      {enCalle.map(({ id, nombre, vehiculo, placa, estado, viaje }) => (
        <li key={id}>
          <div><strong>{nombre}</strong><span className={`repartos-estado is-${estado}`}>{ESTADOS_REPARTIDOR[estado]}</span></div>
          <p>{vehiculo} · {placa} · en la tienda en unos {textoRestante(viaje.vuelve_en_segundos - transcurrido)}</p>
          <ol>
            {viaje.paradas.map((parada) => (
              <li key={parada.pedido_id} className={parada.estado === 'entregado' ? 'is-entregado' : ''}>
                <Link to={`/admin/pedidos/${parada.pedido_id}`}>#{parada.pedido_id} · {parada.cliente}</Link>
                <span>{textoParada(parada, transcurrido)}</span>
              </li>
            ))}
          </ol>
        </li>
      ))}
    </ul>
  );
}

export default function AdminRepartos() {
  const { panel, error, cargar, guardar } = useRepartos();
  const [parametros] = useSearchParams();
  const inicial = parametros.get('pedido');

  return (
    <>
      {error && <div className="admin-panel__notification admin-panel__notification--error" role="alert"><div className="admin-panel__notification-copy"><strong>{error}</strong></div><button type="button" className="admin-catalogo__boton" onClick={cargar}>Reintentar</button></div>}
      {!panel && !error && <p role="status">Cargando repartos…</p>}
      {panel && (
        <div className="repartos">
          <section className="admin-panel__section" aria-labelledby="repartos-nuevo">
            <div className="admin-panel__section-header"><div><h2 className="admin-panel__section-title" id="repartos-nuevo">Pedidos por enviar</h2><p>Elige los pedidos y quién los lleva. Cada cliente recibe un aviso con el repartidor y el tiempo estimado.</p></div></div>
            <NuevoReparto key={inicial} panel={panel} inicial={inicial} alEnviar={guardar} />
          </section>
          <section className="admin-panel__section" aria-labelledby="repartos-calle">
            <div className="admin-panel__section-header"><div><h2 className="admin-panel__section-title" id="repartos-calle">En la calle</h2><p>Salen de la tienda ({panel.tienda.direccion}), entregan en orden y vuelven. Recorrido simulado.</p></div></div>
            <Suspense fallback={<p className="repartos-vacio">Cargando el mapa…</p>}><MapaRepartos panel={panel} /></Suspense>
            <Viajes panel={panel} />
          </section>
        </div>
      )}
    </>
  );
}
