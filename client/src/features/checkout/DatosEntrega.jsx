import { Suspense, lazy, useEffect, useState } from 'react';
import { publicErrorMessage } from '../../shared/api/apiError';
import { obtenerDatosEntrega } from '../delivery/deliveryApi';
import { obtenerUbicacion } from '../delivery/ubicacion';
import CampoPago from './CampoPago';
import { TIPOS_ENVIO } from './envio';

const MapaPunto = lazy(() => import('../delivery/MapaPunto'));

// Dónde, a quién y para qué día se entrega. Propone la última dirección que usó el cliente.
export default function DatosEntrega({ envio, cambiar, errores, children }) {
  const [tienda, setTienda] = useState(null);
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    let vigente = true;
    obtenerDatosEntrega().then(({ tienda: ubicacion, anterior }) => {
      if (!vigente) return;
      setTienda(ubicacion);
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

  const poner = (campo) => (event) => { const { value } = event.target; cambiar((previo) => ({ ...previo, [campo]: value })); };
  const elegir = (punto) => { setAviso(''); cambiar((previo) => ({ ...previo, punto })); };

  return (
    <>
      <div className="checkout-panel__card">
        <div className="checkout-mapa">
          {tienda && <Suspense fallback={null}><MapaPunto tienda={tienda} punto={envio.punto} alElegir={elegir} /></Suspense>}
        </div>
        {tienda && <p className="checkout-note">Sale de Tienda Lunaria: {tienda.direccion}. Toca el mapa para marcar tu casa.</p>}
        <button type="button" className="fashion-link-button" onClick={() => obtenerUbicacion().then(elegir).catch((err) => setAviso(err.message))}>Usar mi ubicación actual</button>
        <p className="checkout-field-error" role="alert">{aviso || errores.punto || ''}</p>
      </div>
      <div className="checkout-panel__fields">
        <div className="checkout-envio" role="radiogroup" aria-label="¿Para cuándo lo quieres?">
          {TIPOS_ENVIO.map(({ valor, etiqueta, detalle }) => (
            <label key={valor}>
              <input type="radio" name="tipo_envio" value={valor} checked={envio.tipo_envio === valor} onChange={poner('tipo_envio')} />
              <strong>{etiqueta}</strong><span>{detalle}</span>
            </label>
          ))}
        </div>
        {children}
        <CampoPago id="checkout-direccion" etiqueta="Dirección" autoComplete="street-address" maxLength={200} placeholder="Calle principal, número y barrio"
          value={envio.direccion} onChange={poner('direccion')} error={errores.direccion} />
        <CampoPago id="checkout-telefono" className="is-half" etiqueta="Teléfono" type="tel" autoComplete="tel" maxLength={20} placeholder="099 123 4567"
          value={envio.telefono} onChange={poner('telefono')} error={errores.telefono} />
        <CampoPago id="checkout-referencia" className="is-half" etiqueta="Referencia (opcional)" maxLength={160} placeholder="Casa blanca, timbre 2"
          value={envio.referencia} onChange={poner('referencia')} />
      </div>
    </>
  );
}
