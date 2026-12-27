import { Link, useLocation } from 'react-router-dom';
import { enlaceMensajes } from '../../mensajes/useVentanaMensajes';
import { textoRestante } from '../../delivery/recorrido';
import { ESTADOS_REPARTIDOR } from './estados';

const hora = (fecha) => new Date(fecha).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const pedidos = (n) => `${n} ${n === 1 ? 'pedido' : 'pedidos'}`;
const textoPrenda = ({ cantidad, nombre, talla, color }) => `${cantidad} × ${[nombre, talla && `talla ${talla}`, color].filter(Boolean).join(', ')}`;

const enPuerta = (parada, transcurrido) => parada.en_puerta || parada.llega_en_segundos - transcurrido <= 0;

// Qué hace el repartidor en este momento.
function ahora(viaje, siguiente, transcurrido) {
  if (!siguiente) {
    const falta = viaje.vuelve_en_segundos - transcurrido;
    return falta > 0 ? `Ya entregó todo. Vuelve a la tienda: llega en ${textoRestante(falta)}.` : 'Ya entregó todo y está llegando a la tienda.';
  }
  const quien = `${siguiente.cliente} (pedido #${siguiente.pedido_id})`;
  if (enPuerta(siguiente, transcurrido)) return `Está en la puerta de ${quien}, entregando.`;
  return `Va hacia ${quien}: llega en ${textoRestante(siguiente.llega_en_segundos - transcurrido)}.`;
}

function textoParada(parada, esSiguiente, transcurrido) {
  if (parada.estado === 'entregado') return `Entregado ${hora(parada.entregado_en)}`;
  if (esSiguiente && enPuerta(parada, transcurrido)) return 'En la puerta';
  return `${esSiguiente ? 'En camino' : 'Después'} · ${textoRestante(parada.llega_en_segundos - transcurrido)}`;
}

// Un viaje paso a paso: salida, cada entrega con sus prendas y el regreso a la tienda.
export default function ViajeEnVivo({ repartidor, transcurrido, color }) {
  const lugar = useLocation();
  const { nombre, vehiculo, placa, estado, viaje } = repartidor;
  const faltan = viaje.paradas.filter((p) => p.estado !== 'entregado');
  const [siguiente] = faltan;
  const entregados = viaje.paradas.length - faltan.length;

  return (
    <li style={{ '--viaje': color }}>
      <div className="viaje-titulo"><strong>{nombre}</strong><span className={`repartos-estado is-${estado}`}>{ESTADOS_REPARTIDOR[estado]}</span></div>
      <p>{vehiculo} · {placa}</p>
      <p className="viaje-ahora">{ahora(viaje, siguiente, transcurrido)}</p>
      <dl className="viaje-cuenta">
        <div><dt>Salió con</dt><dd>{pedidos(viaje.paradas.length)}</dd></div>
        <div><dt>Entregó</dt><dd>{entregados}</dd></div>
        <div><dt>Le queda</dt><dd>{faltan.length}</dd></div>
      </dl>
      <ol className="viaje-pasos">
        <li className="is-hecho"><span aria-hidden="true">✓</span><div><strong>Salió de la tienda</strong></div><em>{hora(viaje.salio_en)}</em></li>
        {viaje.paradas.map((parada, i) => {
          const entregado = parada.estado === 'entregado';
          return (
            <li key={parada.pedido_id} className={entregado ? 'is-hecho' : parada === siguiente ? 'is-actual' : ''}>
              <span aria-hidden="true">{entregado ? '✓' : i + 1}</span>
              <div>
                <Link to={`/admin/pedidos/${parada.pedido_id}`}>#{parada.pedido_id} · {parada.cliente}</Link>
                {!entregado && parada.cliente_id && <Link className="viaje-escribir" to={enlaceMensajes(lugar, parada.cliente_id)}>Escribir</Link>}
                {parada.direccion && <small>{parada.direccion}</small>}
                {parada.prendas.map((prenda, n) => <small key={n}>{textoPrenda(prenda)}</small>)}
              </div>
              <em>{textoParada(parada, parada === siguiente, transcurrido)}</em>
            </li>
          );
        })}
        <li className={siguiente ? '' : 'is-actual'}><span aria-hidden="true">↩</span><div><strong>Vuelve a la tienda</strong></div><em>{siguiente && 'En unos '}{textoRestante(viaje.vuelve_en_segundos - transcurrido)}</em></li>
      </ol>
    </li>
  );
}
