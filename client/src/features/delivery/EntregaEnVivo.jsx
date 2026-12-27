import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import CambioLugar from './CambioLugar';
import MapaEntrega from './MapaEntrega';
import { segundosRestantes, textoRestante } from './recorrido';
import { useEntrega } from './useEntrega';
import { useVentanaMensajes } from '../mensajes/useVentanaMensajes';
import './Entrega.css';

function useAhora(activo) {
  const [ahora, setAhora] = useState(() => performance.now());
  useEffect(() => {
    if (!activo) return undefined;
    const reloj = setInterval(() => setAhora(performance.now()), 1000);
    return () => clearInterval(reloj);
  }, [activo]);
  return ahora;
}

// El día se escribe con la fecha: «mañana» dejaría de ser cierto al abrir la página al día siguiente.
function salida({ fecha_entrega: fecha }) {
  if (!fecha) return 'Sale en el próximo reparto';
  const [anio, mes, dia] = fecha.split('-').map(Number);
  return `Entrega: ${new Date(anio, mes - 1, dia).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })}`;
}

function situacion(entrega, ahora, restante) {
  if (entrega.estado === 'entregado') return ['Pedido entregado', '¡Disfruta tu compra!'];
  if (entrega.estado !== 'enviado') return [salida(entrega), 'Tu pedido está en la tienda. Cuando salga el repartidor verás aquí toda su ruta: cada entrega en orden y su regreso a la tienda.'];
  if (entrega.espera) {
    const { entregas_antes: antes, llega_en_segundos: llega } = entrega.espera;
    const falta = Math.max(1, Math.ceil((llega - (ahora - entrega.recibidaEn) / 1000) / 60));
    return [`Llega en unos ${falta} min`, `Ya salió de la tienda. Antes tiene ${antes === 1 ? '1 entrega' : `${antes} entregas`}.`];
  }
  return restante > 0 ? [`Llega en ${textoRestante(restante)}`, 'Va directo a la casa.'] : ['Llegó a la casa', 'Falta confirmar con «Ya lo recibí».'];
}

// Lista de entregas del viaje: la del cliente marcada; las otras sin datos de nadie.
function RutaDelRepartidor({ viaje, ahora, recibidaEn }) {
  if (!viaje || !viaje.paradas.length) return null;
  const pasado = (ahora - recibidaEn) / 1000;
  const minutos = (s) => Math.max(1, Math.ceil((s - pasado) / 60));
  return (
    <div className="entrega-ruta">
      <strong>Ruta del repartidor: {viaje.paradas.length === 1 ? '1 entrega' : `${viaje.paradas.length} entregas`} y regreso, por calles y en el orden más corto</strong>
      <ol className="entrega-paradas">
        {viaje.paradas.map((p) => (
          <li key={p.orden} className={`${p.tuya ? 'is-tuya' : ''} ${p.entregada ? 'is-entregada' : ''}`}>
            <span>{p.orden}.</span>
            <span>{p.tuya ? 'Tu casa' : 'Otra entrega'}
              {p.entregada ? ' · entregado' : p.actual ? ' · va hacia allá' : ''}
              {!p.entregada && p.llega_en_segundos != null && ` · ~${minutos(p.llega_en_segundos)} min`}</span>
          </li>
        ))}
        {viaje.vuelve_en_segundos != null && (
          <li className="is-regreso"><span>↩</span><span>Regresa a la tienda · ~{minutos(viaje.vuelve_en_segundos)} min</span></li>
        )}
      </ol>
    </div>
  );
}

// Mapa, repartidor y cambio de lugar de un pedido; los mensajes se abren en la ventana de Mensajes. `children` (confirmar) aparece cuando ya llegó.
export default function EntregaEnVivo({ pedido, children }) {
  const { usuario } = useAuth();
  const { entrega, error, cargar, guardar } = useEntrega(pedido.id);
  const [cambiando, setCambiando] = useState(false);
  const [punto, setPunto] = useState(null);
  const ahora = useAhora(entrega?.estado === 'enviado');
  const { abrir } = useVentanaMensajes();

  if (!entrega) {
    return error
      ? <div className="fashion-feedback fashion-feedback-error" role="alert"><p>{error}</p><button type="button" className="fashion-btn-outline" onClick={cargar}>Volver a intentar</button></div>
      : <p className="fashion-tracking-loading" role="status">Cargando el mapa…</p>;
  }

  const activo = entrega.estado !== 'entregado' && pedido.estado !== 'entregado';
  // `ahora` se renueva cada segundo: justo tras recibir datos puede ser un poco anterior.
  const instante = Math.max(ahora, entrega.recibidaEn);
  const restante = segundosRestantes(entrega, instante);
  const enPuerta = entrega.estado === 'enviado' && !entrega.espera && restante <= 0;
  const [titulo, detalle] = situacion(entrega, instante, restante);
  const cerrar = () => { setCambiando(false); setPunto(null); };
  const recargo = Number(entrega.recargo);
  const esCliente = Number(pedido.usuario_id) === Number(usuario?.id);
  const chat = esCliente ? 'tienda' : pedido.usuario_id;

  return (
    <div className="entrega">
      <section className="entrega-principal" aria-label="Entrega en vivo">
        <MapaEntrega entrega={entrega} eligiendo={cambiando && activo} punto={cambiando ? punto : null} alElegir={cambiando && activo ? setPunto : null} />
        <div className="entrega-ficha">
          <div className="entrega-tiempo"><strong>{titulo}</strong><span>{detalle}</span></div>
          {entrega.repartidor && (
            <div className="entrega-repartidor">
              <span className="entrega-avatar" aria-hidden="true">{entrega.repartidor.nombre[0]}</span>
              <div><strong>{entrega.repartidor.nombre}</strong><span>{entrega.repartidor.vehiculo} · {entrega.repartidor.placa}</span></div>
            </div>
          )}
          <RutaDelRepartidor viaje={entrega.viaje} ahora={instante} recibidaEn={entrega.recibidaEn} />
          {enPuerta && children}
          <p className="entrega-nota">Sale de: Tienda Lunaria, {entrega.tienda.direccion}</p>
          {entrega.destino.direccion && <p className="entrega-nota">Llega a: {entrega.destino.direccion}{entrega.destino.referencia && ` · ${entrega.destino.referencia}`}</p>}
          {recargo > 0 && (
            <p className="entrega-recargo">Recargo por cambio de lugar: <strong>+${entrega.recargo}</strong><br />
              Total con recargo: <strong>${(Number(pedido.total) + recargo).toFixed(2)}</strong> <small>(simulado, no se cobra a tu tarjeta)</small></p>
          )}
          {activo && (cambiando
            ? <CambioLugar pedidoId={pedido.id} punto={punto} alElegir={setPunto} alCerrar={cerrar} alGuardar={(datos) => { guardar(datos); cerrar(); }} />
            : <button type="button" className="fashion-btn-outline" onClick={() => setCambiando(true)}>Cambiar lugar de entrega</button>)}
          {chat && (
            <button type="button" className="fashion-btn-outline" onClick={() => abrir(chat)}>
              {esCliente ? 'Escribir a la tienda' : 'Escribir al cliente'}
            </button>
          )}
          <p className="entrega-simulado">Reparto simulado con fines académicos.</p>
        </div>
      </section>
    </div>
  );
}
