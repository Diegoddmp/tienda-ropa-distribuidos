import { useEffect, useState } from 'react';
import { publicErrorMessage } from '../../shared/api/apiError';
import { cambiarEntrega, cotizarCambio } from './deliveryApi';
import { obtenerUbicacion } from './ubicacion';

// Pasos para cambiar el lugar: marcar el punto, ver el recargo y confirmar.
export default function CambioLugar({ pedidoId, punto, alElegir, alGuardar, alCerrar }) {
  const [cotizacion, setCotizacion] = useState(null);
  const [direccion, setDireccion] = useState('');
  const [referencia, setReferencia] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!punto) return undefined;
    let vigente = true;
    cotizarCambio(pedidoId, punto)
      .then(({ recargo }) => { if (vigente) { setCotizacion({ punto, recargo }); setError(''); } })
      .catch((err) => { if (vigente) { setCotizacion(null); setError(publicErrorMessage(err, 'No pudimos calcular el recargo.')); } });
    return () => { vigente = false; };
  }, [pedidoId, punto]);

  const lista = cotizacion?.punto === punto && punto !== null;

  const usarUbicacion = () => obtenerUbicacion().then(alElegir).catch((err) => setError(err.message));

  const confirmar = async (event) => {
    event.preventDefault();
    setGuardando(true);
    setError('');
    try {
      alGuardar(await cambiarEntrega(pedidoId, { ...punto, direccion, referencia }));
    } catch (err) {
      setError(publicErrorMessage(err, 'No pudimos cambiar el lugar de entrega.'));
      setGuardando(false);
    }
  };

  return (
    <form className="entrega-cambio" onSubmit={confirmar}>
      <p>{punto ? 'Puedes tocar otro punto para corregirlo.' : <><strong>Toca el mapa</strong> donde quieres recibir tu pedido.</>}</p>
      <button type="button" className="entrega-enlace" onClick={usarUbicacion}>Usar mi ubicación actual</button>
      {punto && (
        <>
          <label>Nueva dirección
            <input value={direccion} onChange={(e) => setDireccion(e.target.value)} minLength={5} maxLength={200} required placeholder="Calle principal, número y barrio" />
          </label>
          <label>Referencia (opcional)
            <input value={referencia} onChange={(e) => setReferencia(e.target.value)} maxLength={160} placeholder="Casa blanca, timbre 2" />
          </label>
        </>
      )}
      {lista && <p className="entrega-recargo" role="status">{Number(cotizacion.recargo) > 0 ? <>Recargo por el cambio: <strong>+${cotizacion.recargo}</strong></> : 'Sin recargo'}</p>}
      {error && <p className="entrega-error" role="alert">{error}</p>}
      <div className="entrega-botones">
        <button type="submit" className="fashion-btn-primary" disabled={!lista || guardando}>{guardando ? 'Guardando…' : 'Confirmar lugar'}</button>
        <button type="button" className="fashion-btn-outline" onClick={alCerrar} disabled={guardando}>Volver</button>
      </div>
    </form>
  );
}
