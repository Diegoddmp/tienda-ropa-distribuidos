import { Suspense, useEffect, useState } from 'react';
import { publicErrorMessage } from '../../../shared/api/apiError';
import { agruparPorDia } from './grupos';
import { despachar, planificarRuta } from './repartosApi';
import { cargaDiferida } from '../../../shared/ui/cargaDiferida';

const MapaPlan = cargaDiferida(() => import('./MapaPlan'));

// Elegir pedidos y repartidor. `inicial`: pedido que ya viene elegido desde la campana o desde Pedidos.
export default function NuevoReparto({ panel, inicial, alEnviar }) {
  const { por_despachar: pedidos, repartidores, hoy, paradas_maximas: maximo, horario } = panel;
  // Las compras llegan a cualquier hora; los repartidores solo salen dentro de la jornada (el servidor también lo exige).
  const cerrado = horario && !horario.en_jornada;
  const [marcados, setMarcados] = useState(() => new Set(inicial ? [String(inicial)] : []));
  const [elegido, setElegido] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');

  // El que lleva más tiempo en la tienda va primero: así el trabajo se reparte. Después, los que ya van
  // entregando y aún tienen lugar: el pedido se suma a su ruta y se recalcula el orden.
  const pendientesDe = (r) => r.viaje?.paradas.filter((p) => p.estado === 'enviado').length ?? 0;
  const libres = [
    ...repartidores.filter((r) => r.activo && r.estado === 'en_tienda')
      .toSorted((a, b) => new Date(a.disponible_desde) - new Date(b.disponible_desde)),
    ...repartidores.filter((r) => r.activo && r.estado === 'entregando' && pendientesDe(r) < maximo),
  ];
  const repartidor = libres.find((r) => String(r.id) === elegido) ?? libres[0];
  const enCalle = repartidor?.estado === 'entregando';
  const cupo = maximo - (repartidor ? pendientesDe(repartidor) : 0);
  // Un pedido pudo salir o cancelarse desde otra pantalla.
  // En modo demostración (sin horario) también pueden salir los de la próxima jornada.
  const grupos = agruparPorDia(pedidos, hoy).map((g) => (horario?.libre ? { ...g, urgente: true } : g));
  const seleccion = grupos.filter((g) => g.urgente).flatMap((g) => g.pedidos).map((p) => String(p.id)).filter((id) => marcados.has(id));
  const clavePlan = seleccion.length ? `${seleccion.toSorted().join(',')}${enCalle ? `@${repartidor.id}` : ''}` : '';

  // Ruta más corta de los pedidos elegidos: se recalcula al marcar o desmarcar (con una pausa corta).
  const [plan, setPlan] = useState({ clave: '', datos: null, error: '' });
  useEffect(() => {
    if (!clavePlan) return undefined;
    const [ids, enRuta] = clavePlan.split('@');
    const control = new AbortController();
    const espera = setTimeout(() => {
      planificarRuta(ids.split(','), enRuta, control.signal)
        .then((datos) => setPlan({ clave: clavePlan, datos, error: '' }))
        .catch((err) => { if (!control.signal.aborted) setPlan({ clave: clavePlan, datos: null, error: publicErrorMessage(err, 'No se pudo calcular la ruta.') }); });
    }, 300);
    return () => { clearTimeout(espera); control.abort(); };
  }, [clavePlan]);
  const planVigente = plan.clave === clavePlan ? plan : { datos: null, error: '' };

  const marcar = (ids, activo) => {
    setError('');
    setMarcados((previos) => {
      const nuevos = new Set(previos);
      ids.forEach((id) => (activo ? nuevos.add(id) : nuevos.delete(id)));
      return nuevos;
    });
  };

  const enviar = async (event) => {
    event.preventDefault();
    setEnviando(true);
    setError('');
    try {
      alEnviar(await despachar(repartidor.id, seleccion));
      setMarcados(new Set());
      setElegido('');
    } catch (err) {
      setError(publicErrorMessage(err, 'No se pudo enviar al repartidor.'));
    } finally {
      setEnviando(false);
    }
  };

  if (!pedidos.length) return <p className="repartos-vacio">No hay pedidos por enviar. Cuando marques uno como preparado, aparecerá aquí.</p>;

  return (
    <form className="repartos-nuevo" onSubmit={enviar}>
      {cerrado && <p className="repartos-espera" role="status">Fuera del horario de reparto ({horario.jornada.desde} a {horario.jornada.hasta}, lunes a sábado). Puedes preparar los pedidos; se envían cuando empiece la jornada.</p>}
      {grupos.map(({ titulo, urgente, pedidos: grupo }) => {
        const ids = grupo.map((p) => String(p.id));
        const todos = ids.every((id) => marcados.has(id));
        return (
          <fieldset key={titulo} disabled={enviando || !urgente}>
            <legend>{titulo} ({grupo.length})</legend>
            {urgente
              ? <button type="button" className="repartos-todos" onClick={() => marcar(ids, !todos)}>{todos ? 'Quitar todos' : 'Elegir todos'}</button>
              : <span className="repartos-espera">Salen en la próxima jornada</span>}
            {grupo.map((p) => (
              <label key={p.id}>
                {urgente && <input type="checkbox" checked={marcados.has(String(p.id))} onChange={(event) => marcar([String(p.id)], event.target.checked)} />}
                <span><strong>#{p.id} · {p.nombre_cliente}</strong>
                  <small>{[p.direccion ?? 'Sin dirección escrita', p.referencia, p.telefono_contacto].filter(Boolean).join(' · ')}</small></span>
              </label>
            ))}
          </fieldset>
        );
      })}
      {seleccion.length > 0 && seleccion.length <= cupo && (
        <section className="repartos-plan" aria-label="Ruta planificada">
          <h3>{enCalle ? `Nueva ruta de ${repartidor.nombre}` : 'Ruta más corta'} {planVigente.datos && <small>{planVigente.datos.km} km · vuelve a la tienda en {planVigente.datos.regreso_min} min</small>}</h3>
          {planVigente.error && <p className="repartos-error" role="alert">{planVigente.error}</p>}
          {!planVigente.datos && !planVigente.error && <p className="repartos-espera">Calculando el mejor orden…</p>}
          {planVigente.datos && (
            <>
              <ol className="repartos-plan__paradas">
                {planVigente.datos.paradas.map((p) => (
                  <li key={p.pedido_id}><strong>{p.orden}. #{p.pedido_id} · {p.nombre_cliente}{enCalle && p.nueva && ' (nuevo)'}</strong><span>{p.direccion ?? 'Sin dirección escrita'}</span><em>llega en {p.llega_min} min</em></li>
                ))}
              </ol>
              <Suspense fallback={null}><MapaPlan plan={planVigente.datos} /></Suspense>
              <p className="repartos-espera">Orden óptimo entre todas las combinaciones, por el camino más corto en calles (Dijkstra). Tiempos reales; en el mapa en vivo la moto va más rápido para la demostración.</p>
            </>
          )}
        </section>
      )}
      <div className="repartos-envio">
        <label>Repartidor
          <select className="admin-panel__select" value={repartidor?.id ?? ''} onChange={(event) => setElegido(event.target.value)} disabled={enviando || !libres.length}>
            {!libres.length && <option value="">Todos están en la calle</option>}
            {libres.map((r) => (
              <option key={r.id} value={r.id}>
                {r.estado === 'entregando' ? `${r.nombre} · en camino con ${pendientesDe(r)} — se suma a su ruta` : `${r.nombre} · ${r.vehiculo}`}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="admin-catalogo__boton admin-catalogo__boton--principal"
          disabled={enviando || cerrado || !repartidor || !seleccion.length || seleccion.length > cupo}>
          {enviando ? 'Enviando…' : enCalle ? 'Sumar a su ruta' : seleccion.length > 1 ? `Enviar ${seleccion.length} pedidos` : 'Enviar pedido'}
        </button>
      </div>
      {seleccion.length > cupo && <p className="repartos-error" role="alert">Un repartidor lleva hasta {maximo} pedidos por viaje{enCalle && ` (${repartidor.nombre} ya lleva ${pendientesDe(repartidor)})`}.</p>}
      {error && <p className="repartos-error" role="alert">{error}</p>}
    </form>
  );
}
