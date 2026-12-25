import { useState } from 'react';
import { publicErrorMessage } from '../../../shared/api/apiError';
import { despachar } from './repartosApi';

const GRUPOS = [
  { titulo: 'Para hoy', incluye: (pedido, hoy) => !pedido.fecha_entrega || pedido.fecha_entrega <= hoy },
  { titulo: 'Para mañana', incluye: (pedido, hoy) => pedido.fecha_entrega > hoy },
];

// Elegir pedidos y repartidor. `inicial`: pedido que ya viene elegido desde la campana o desde Pedidos.
export default function NuevoReparto({ panel, inicial, alEnviar }) {
  const { por_despachar: pedidos, repartidores, hoy, paradas_maximas: maximo } = panel;
  const [marcados, setMarcados] = useState(() => new Set(inicial ? [String(inicial)] : []));
  const [elegido, setElegido] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');

  // El que lleva más tiempo en la tienda va primero: así el trabajo se reparte.
  const libres = repartidores.filter((r) => r.activo && r.estado === 'en_tienda')
    .toSorted((a, b) => new Date(a.disponible_desde) - new Date(b.disponible_desde));
  const repartidor = libres.find((r) => String(r.id) === elegido) ?? libres[0];
  // Un pedido pudo salir o cancelarse desde otra pantalla.
  const seleccion = pedidos.map((p) => String(p.id)).filter((id) => marcados.has(id));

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

  if (!pedidos.length) return <p className="repartos-vacio">No hay pedidos por enviar. Cuando un pedido esté preparado aparecerá aquí.</p>;

  return (
    <form className="repartos-nuevo" onSubmit={enviar}>
      {GRUPOS.map(({ titulo, incluye }) => {
        const grupo = pedidos.filter((p) => incluye(p, hoy));
        if (!grupo.length) return null;
        const ids = grupo.map((p) => String(p.id));
        const todos = ids.every((id) => marcados.has(id));
        return (
          <fieldset key={titulo} disabled={enviando}>
            <legend>{titulo} ({grupo.length})</legend>
            <button type="button" className="repartos-todos" onClick={() => marcar(ids, !todos)}>{todos ? 'Quitar todos' : 'Elegir todos'}</button>
            {grupo.map((p) => (
              <label key={p.id}>
                <input type="checkbox" checked={marcados.has(String(p.id))} onChange={(event) => marcar([String(p.id)], event.target.checked)} />
                <span><strong>#{p.id} · {p.nombre_cliente}</strong>
                  <small>{[p.direccion ?? 'Sin dirección escrita', p.referencia, p.telefono_contacto].filter(Boolean).join(' · ')}</small></span>
              </label>
            ))}
          </fieldset>
        );
      })}
      <div className="repartos-envio">
        <label>Repartidor
          <select className="admin-panel__select" value={repartidor?.id ?? ''} onChange={(event) => setElegido(event.target.value)} disabled={enviando || !libres.length}>
            {!libres.length && <option value="">Todos están en la calle</option>}
            {libres.map((r) => <option key={r.id} value={r.id}>{r.nombre} · {r.vehiculo}</option>)}
          </select>
        </label>
        <button type="submit" className="admin-catalogo__boton admin-catalogo__boton--principal"
          disabled={enviando || !repartidor || !seleccion.length || seleccion.length > maximo}>
          {enviando ? 'Enviando…' : seleccion.length > 1 ? `Enviar ${seleccion.length} pedidos` : 'Enviar pedido'}
        </button>
      </div>
      {seleccion.length > maximo && <p className="repartos-error" role="alert">Un repartidor lleva hasta {maximo} pedidos por viaje.</p>}
      {error && <p className="repartos-error" role="alert">{error}</p>}
    </form>
  );
}
