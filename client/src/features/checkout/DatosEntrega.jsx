import { Suspense, useEffect, useRef, useState } from 'react';
import { publicErrorMessage } from '../../shared/api/apiError';
import { estimarEntrega, obtenerDatosEntrega } from '../delivery/deliveryApi';
import { obtenerUbicacion } from '../delivery/ubicacion';
import { buscarDireccion, nombreDelPunto } from '../delivery/geocodificar';
import CampoPago from './CampoPago';
import { opcionesDeEnvio } from './envio';
import { cargaDiferida } from '../../shared/ui/cargaDiferida';

const MapaPunto = cargaDiferida(() => import('../delivery/MapaPunto'));

// Dónde, a quién y cómo se entrega (normal o exprés). Propone la última dirección que usó el cliente.
export default function DatosEntrega({ envio, cambiar, errores, children }) {
  const [tienda, setTienda] = useState(null);
  const [reglas, setReglas] = useState(null);
  const [aviso, setAviso] = useState('');
  // Calle y barrio del punto marcado: así se ve si el pin está de verdad donde dice la dirección.
  const [lugar, setLugar] = useState({ punto: null, nombre: '' });
  const [busqueda, setBusqueda] = useState({ estado: 'quieta', lugares: [], error: '' });
  // Minutos del servidor para el punto marcado: el mismo camino más corto (Dijkstra) que hará el repartidor.
  const [estimado, setEstimado] = useState({ punto: null, datos: null });
  // Texto que puso el mapa (no la persona): solo ese se puede reemplazar al mover el punto.
  const direccionAuto = useRef('');

  useEffect(() => {
    let vigente = true;
    obtenerDatosEntrega().then(({ tienda: ubicacion, anterior, horario, reparto }) => {
      if (!vigente) return;
      setTienda(ubicacion);
      if (horario && reparto) setReglas({ horario, reparto });
      if (!anterior) return;
      const { lat, lng, direccion, referencia, telefono } = anterior;
      // Solo completa lo que la persona todavía no escribió.
      cambiar((previo) => ({
        ...previo, punto: previo.punto ?? { lat, lng }, direccion: previo.direccion || direccion,
        referencia: previo.referencia || referencia || '', telefono: previo.telefono || telefono || '',
      }));
    }).catch((err) => { if (vigente) setAviso(publicErrorMessage(err, 'No pudimos cargar el mapa. Recarga la página.')); });
    return () => { vigente = false; };
  }, [cambiar]);

  useEffect(() => {
    if (!envio.punto) return undefined;
    const control = new AbortController();
    const espera = setTimeout(() => {
      estimarEntrega(envio.punto, control.signal)
        .then((datos) => setEstimado({ punto: envio.punto, datos }))
        .catch(() => { /* Sin respuesta: queda la aproximación local. */ });
    }, 250);
    return () => { clearTimeout(espera); control.abort(); };
  }, [envio.punto]);

  // Al mover el punto se averigua qué calle es (espera medio segundo para no consultar en cada toque).
  useEffect(() => {
    if (!envio.punto) return undefined;
    const control = new AbortController();
    const espera = setTimeout(() => {
      nombreDelPunto(envio.punto, control.signal).then((nombre) => {
        setLugar({ punto: envio.punto, nombre });
        // Si la persona no escribió la dirección, se completa con la del punto.
        if (nombre) {
          cambiar((previo) => {
            if (previo.direccion.trim() && previo.direccion !== direccionAuto.current) return previo;
            direccionAuto.current = nombre;
            return { ...previo, direccion: nombre };
          });
        }
      }).catch(() => { if (!control.signal.aborted) setLugar({ punto: envio.punto, nombre: '' }); });
    }, 500);
    return () => { clearTimeout(espera); control.abort(); };
  }, [envio.punto, cambiar]);

  const poner = (campo) => (event) => { const { value } = event.target; cambiar((previo) => ({ ...previo, [campo]: value })); };
  const elegir = (punto) => { setAviso(''); setBusqueda({ estado: 'quieta', lugares: [], error: '' }); cambiar((previo) => ({ ...previo, punto })); };
  const envios = reglas && tienda && opcionesDeEnvio({ ...reglas, tienda }, envio.punto, estimado.punto === envio.punto ? estimado.datos : null);
  // Si el exprés deja de poder pedirse (hora o distancia), no queda marcado.
  const expresDisponible = envios?.opciones.find((o) => o.valor === 'expres').disponible;
  useEffect(() => {
    if (expresDisponible === false) cambiar((previo) => (previo.tipo_envio === 'expres' ? { ...previo, tipo_envio: 'normal' } : previo));
  }, [expresDisponible, cambiar]);

  const buscar = async () => {
    const texto = envio.direccion.trim();
    if (texto.length < 4) { setBusqueda({ estado: 'quieta', lugares: [], error: 'Escribe la calle y el barrio para buscarla.' }); return; }
    setBusqueda({ estado: 'buscando', lugares: [], error: '' });
    try {
      const lugares = await buscarDireccion(texto);
      setBusqueda({ estado: 'lista', lugares, error: lugares.length ? '' : 'No encontramos esa dirección en Quito. Prueba con la calle principal y el barrio, o toca el mapa.' });
    } catch (err) {
      setBusqueda({ estado: 'quieta', lugares: [], error: err.message });
    }
  };
  const tomarLugar = ({ lat, lng }) => elegir({ lat, lng });
  const nombreMarcado = lugar.punto === envio.punto ? lugar.nombre : '';

  return (
    <>
      <div className="checkout-panel__card">
        <div className="checkout-mapa">
          {tienda && <Suspense fallback={null}><MapaPunto tienda={tienda} punto={envio.punto} alElegir={elegir} /></Suspense>}
        </div>
        {envio.punto
          ? <p className="checkout-marcado" aria-live="polite"><span aria-hidden="true">📍</span> Punto marcado: <strong>{nombreMarcado || 'buscando la calle…'}</strong>
            <small>Revisa que sea tu casa. Si no, toca el lugar exacto en el mapa o busca tu dirección.</small></p>
          : tienda && <p className="checkout-note">Sale de Tienda Lunaria: {tienda.direccion}. Toca el mapa o busca tu dirección para marcar tu casa.</p>}
        <button type="button" className="fashion-link-button" onClick={() => obtenerUbicacion().then(elegir).catch((err) => setAviso(err.message))}>Usar mi ubicación actual</button>
        <p className="checkout-field-error" role="alert">{aviso || errores.punto || ''}</p>
      </div>
      <div className="checkout-panel__fields">
        {envios && (
          <div className="checkout-entrega">
            <div className="checkout-entrega__lista" role="radiogroup" aria-label="Forma de envío">
              {envios.opciones.map(({ valor, nombre, precio, titulo, detalle, disponible, motivo }) => (
                <label key={valor} className={`checkout-entrega__opcion${disponible ? '' : ' is-apagada'}`}>
                  <input type="radio" name="tipo_envio" value={valor} checked={envio.tipo_envio === valor} disabled={!disponible} onChange={poner('tipo_envio')} />
                  <span className="checkout-entrega__texto">
                    <span className="checkout-entrega__nombre">{nombre}<em>{disponible ? precio : motivo}</em></span>
                    <strong>{titulo}</strong>
                    <span>{detalle}</span>
                  </span>
                </label>
              ))}
            </div>
            {envios.fuera && <p className="checkout-field-error" role="alert">{envios.aviso}</p>}
            <small>{reglas.horario.texto}</small>
          </div>
        )}
        {children}
        <CampoPago id="checkout-direccion" etiqueta="Dirección" autoComplete="street-address" maxLength={200} placeholder="Calle principal, número y barrio"
          value={envio.direccion} onChange={poner('direccion')} error={errores.direccion}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); buscar(); } }} />
        <div className="checkout-buscar">
          <button type="button" className="fashion-link-button" onClick={buscar} disabled={busqueda.estado === 'buscando'}>
            {busqueda.estado === 'buscando' ? 'Buscando…' : 'Buscar esta dirección en el mapa'}
          </button>
          {busqueda.error && <p className="checkout-field-error" role="alert">{busqueda.error}</p>}
          {busqueda.lugares.length > 0 && (
            <ul className="checkout-buscar__lista" aria-label="Lugares encontrados">
              {busqueda.lugares.map((l) => (
                <li key={`${l.lat},${l.lng}`}>
                  <button type="button" onClick={() => tomarLugar(l)} title={l.detalle}><strong>{l.nombre}</strong><small>{l.detalle}</small></button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <CampoPago id="checkout-telefono" className="is-half" etiqueta="Teléfono" type="tel" autoComplete="tel" maxLength={20} placeholder="099 123 4567"
          value={envio.telefono} onChange={poner('telefono')} error={errores.telefono} />
        <CampoPago id="checkout-referencia" className="is-half" etiqueta="Referencia (opcional)" maxLength={160} placeholder="Casa blanca, timbre 2"
          value={envio.referencia} onChange={poner('referencia')} />
      </div>
    </>
  );
}
