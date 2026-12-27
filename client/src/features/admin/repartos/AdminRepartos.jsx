import { Suspense} from 'react';
import { useSearchParams } from 'react-router-dom';
import NuevoReparto from './NuevoReparto';
import ViajeEnVivo from './ViajeEnVivo';
import { colorDe } from './colores';
import { useRepartos } from './useRepartos';
import { useTranscurrido } from './useTranscurrido';
import './Repartos.css';
import { cargaDiferida } from '../../../shared/ui/cargaDiferida';

const MapaRepartos = cargaDiferida(() => import('./MapaRepartos'));

function Viajes({ panel }) {
  const transcurrido = useTranscurrido(panel.recibidaEn);
  const enCalle = panel.repartidores.filter((r) => r.viaje);
  if (!enCalle.length) return <p className="repartos-vacio">Todos los repartidores están en la tienda.</p>;
  return (
    <ul className="repartos-viajes">
      {enCalle.map((r) => <ViajeEnVivo key={r.id} repartidor={r} transcurrido={transcurrido} color={colorDe(panel.repartidores, r.id)} />)}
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
            <div className="admin-panel__section-header"><div><h2 className="admin-panel__section-title" id="repartos-nuevo">Preparados, por enviar</h2><p>Elige los pedidos y quién los lleva. Cada cliente recibe un aviso con el repartidor y el tiempo estimado.</p></div></div>
            <NuevoReparto key={inicial} panel={panel} inicial={inicial} alEnviar={guardar} />
          </section>
          <section className="admin-panel__section" aria-labelledby="repartos-calle">
            <div className="admin-panel__section-header"><div><h2 className="admin-panel__section-title" id="repartos-calle">En la calle</h2><p>Salen de la tienda ({panel.tienda.direccion}), entregan en orden y vuelven. Recorrido simulado.</p></div></div>
            <Suspense fallback={<p className="repartos-vacio">Cargando el mapa…</p>}><MapaRepartos panel={panel} /></Suspense>
            {panel.repartidores.some((r) => r.viaje) && <p className="repartos-leyenda"><span>Línea clara: ya recorrido</span><span>Línea fuerte: va por aquí</span><span>Puntos: lo que sigue y el regreso</span></p>}
            <Viajes panel={panel} />
          </section>
        </div>
      )}
    </>
  );
}
