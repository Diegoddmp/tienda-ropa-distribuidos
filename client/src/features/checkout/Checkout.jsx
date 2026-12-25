import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { obtenerTarjetasPrueba, pagarPedido } from './checkoutApi';
import {
  MARCAS, TARJETAS_PRUEBA_RESPALDO, detectarMarca, dinero, formatearNumero, formatearVencimiento,
  soloDigitos, validarFormulario,
} from './tarjeta';
import CampoPago from './CampoPago';
import CampoTarjeta from './CampoTarjeta';
import DatosEntrega from './DatosEntrega';
import { ENVIO_VACIO, TIPOS_ENVIO, cuerpoEnvio, validarEnvio } from './envio';
import PagoAprobado from './PagoAprobado';
import TarjetasPrueba from './TarjetasPrueba';
import TarjetaVisual from './TarjetaVisual';
import './Checkout.css';

const PASOS_PROCESO = ['Validando la tarjeta de prueba', 'Autorizando el pago simulado', 'Registrando tu pedido'];
const FORM_VACIO = { numero: '', titular: '', vencimiento: '', cvv: '' };

function vencimientoDemo() {
  const d = new Date();
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String((d.getFullYear() + 3) % 100).padStart(2, '0')}`;
}

export default function Checkout() {
  const { cart, totalAmount, totalItemsCount, clearCart, onOrderPaid } = useOutletContext();
  const { usuario } = useAuth();
  const navigate = useNavigate();

  const [nombre, setNombre] = useState(() => (usuario ? `${usuario.nombre} ${usuario.apellido || ''}`.trim() : ''));
  // El titular suele ser quien compra: se propone su nombre y se puede cambiar.
  const [form, setForm] = useState(() => ({ ...FORM_VACIO, titular: nombre }));
  const [envio, setEnvio] = useState(ENVIO_VACIO);
  const [tocados, setTocados] = useState({});
  const [campoActivo, setCampoActivo] = useState(null);
  const [tarjetasPrueba, setTarjetasPrueba] = useState(TARJETAS_PRUEBA_RESPALDO);
  const [fase, setFase] = useState('formulario'); // formulario | procesando | aprobado | rechazado
  const [pasoProceso, setPasoProceso] = useState(0);
  const [resultado, setResultado] = useState(null);
  const [error, setError] = useState('');
  const [reintentable, setReintentable] = useState(false);
  // Una clave por intento de compra. Solo se reutiliza si la respuesta se perdió (fallo de red),
  // para que el servidor devuelva el mismo resultado en lugar de cobrar dos veces.
  const claveRef = useRef(null);
  const enviandoRef = useRef(false);

  const marca = detectarMarca(form.numero);
  const errores = useMemo(() => validarFormulario(form, tarjetasPrueba), [form, tarjetasPrueba]);
  const nombreValido = nombre.trim().length > 0 && [...nombre.trim()].length <= 100;
  const erroresEnvio = validarEnvio(envio);
  const formularioValido = nombreValido && Object.keys({ ...errores, ...erroresEnvio }).length === 0;

  useEffect(() => {
    let activo = true;
    obtenerTarjetasPrueba()
      .then((r) => (r.ok ? r.json() : null))
      .then((datos) => { if (activo && Array.isArray(datos?.tarjetas)) setTarjetasPrueba(datos.tarjetas); })
      .catch(() => {});
    return () => { activo = false; };
  }, []);

  // Datos nuevos → intento nuevo.
  const nuevoIntento = useCallback(() => {
    setError('');
    setReintentable(false);
    claveRef.current = null;
  }, []);

  const cambiarEnvio = useCallback((actualizar) => { nuevoIntento(); setEnvio(actualizar); }, [nuevoIntento]);

  const cambiar = (campo, valor) => {
    nuevoIntento();
    setForm((prev) => {
      if (campo === 'numero') return { ...prev, numero: formatearNumero(valor) };
      if (campo === 'vencimiento') return { ...prev, vencimiento: formatearVencimiento(valor, prev.vencimiento) };
      if (campo === 'cvv') return { ...prev, cvv: soloDigitos(valor).slice(0, MARCAS[detectarMarca(prev.numero)]?.cvv || 4) };
      return { ...prev, [campo]: valor.slice(0, 100) };
    });
  };

  const usarTarjeta = (tarjeta) => {
    nuevoIntento();
    setForm({
      numero: formatearNumero(tarjeta.numero),
      titular: form.titular || nombre || 'Cliente de Prueba',
      vencimiento: vencimientoDemo(),
      cvv: tarjeta.marca === 'amex' ? '1234' : '123',
    });
    setTocados({});
  };

  const mostrarError = (campo) => (tocados[campo] || tocados.enviar) && errores[campo];

  const salir = (campo) => {
    setCampoActivo(null);
    setTocados((previos) => ({ ...previos, [campo]: true }));
  };

  const pagar = async (event) => {
    event.preventDefault();
    setTocados({ enviar: true });
    if (!formularioValido || enviandoRef.current || cart.length === 0) return;

    enviandoRef.current = true;
    setError('');
    setReintentable(false);
    setFase('procesando');
    setPasoProceso(0);
    claveRef.current ||= crypto.randomUUID();

    // Animación de pasos mientras responde el servidor (mínimo ~1.5 s para que se lea).
    const temporizadores = PASOS_PROCESO.slice(1).map((_, i) => setTimeout(() => setPasoProceso(i + 1), 550 * (i + 1)));
    const espera = new Promise((r) => setTimeout(r, 1500));

    try {
      const [respuesta] = await Promise.all([
        pagarPedido({
          nombre_cliente: nombre.trim(),
          entrega: cuerpoEnvio(envio),
          items: cart.map((item) => ({ variante_id: item.variante_id, cantidad: item.quantity })),
          tarjeta: { numero: soloDigitos(form.numero), titular: form.titular.trim(), vencimiento: form.vencimiento, cvv: form.cvv },
        }, claveRef.current),
        espera,
      ]);
      const datos = await respuesta.json().catch(() => null);

      if (respuesta.status === 201 || respuesta.status === 200) {
        claveRef.current = null;
        setResultado(datos);
        setFase('aprobado');
        clearCart();
        onOrderPaid?.(datos.pedido);
        setForm(FORM_VACIO);
        return;
      }
      if (respuesta.status === 402) {
        claveRef.current = null;
        setResultado(datos);
        setForm((prev) => ({ ...prev, numero: '', cvv: '' }));
        setTocados({});
        setFase('rechazado');
        return;
      }
      if (respuesta.status === 401) {
        setFase('formulario');
        navigate('/login', { state: { desde: '/checkout' } });
        return;
      }
      const mensaje = datos?.message || datos?.mensaje || 'No se pudo procesar el pago.';
      if (respuesta.status >= 500) {
        // Respuesta incierta: se puede reintentar con la misma clave sin riesgo de doble cobro.
        setReintentable(true);
        setError(`${mensaje} Puedes reintentar: no se cobrará dos veces.`);
      } else {
        claveRef.current = null;
        setError(datos?.detail && datos.detail !== mensaje ? `${mensaje}. ${datos.detail}` : mensaje);
      }
      setFase('formulario');
    } catch {
      setReintentable(true);
      setError('Se perdió la conexión con la tienda. Puedes reintentar: no se cobrará dos veces.');
      setFase('formulario');
    } finally {
      temporizadores.forEach(clearTimeout);
      enviandoRef.current = false;
    }
  };

  if (fase === 'aprobado' && resultado) return <PagoAprobado resultado={resultado} />;

  // ---------- Bolsa vacía ----------
  if (cart.length === 0 && fase !== 'procesando') {
    return (
      <section className="fashion-status" role="status">
        <span className="fashion-eyebrow">Checkout</span>
        <h1>Tu bolsa está vacía.</h1>
        <p>Agrega prendas para continuar con el pago.</p>
        <Link to="/" className="fashion-btn-outline">Explorar la colección</Link>
      </section>
    );
  }

  return (
    <section className="checkout" aria-labelledby="checkout-title">
      <header className="checkout__header">
        <h1 id="checkout-title">Finaliza tu compra</h1>
        <p className="checkout__badge" role="note">Pago simulado · sin dinero real</p>
      </header>

      {fase === 'rechazado' && resultado && (
        <div className="checkout-alert checkout-alert--error" role="alert">
          <strong>{resultado.message || 'Pago rechazado'}</strong>
          <span>{resultado.detail} Tarjeta •••• {resultado.pago?.ultimos4} · Referencia {resultado.pago?.referencia}</span>
          <button type="button" className="fashion-link-button" onClick={() => { setFase('formulario'); setResultado(null); }}>Probar con otra tarjeta</button>
        </div>
      )}

      <form className="checkout__grid" onSubmit={pagar} noValidate aria-busy={fase === 'procesando'}>
        <div className="checkout__datos">
          <fieldset className="checkout-panel" disabled={fase === 'procesando'}>
            <legend>1. Entrega</legend>
            <DatosEntrega envio={envio} cambiar={cambiarEnvio} errores={tocados.enviar ? erroresEnvio : {}}>
              <CampoPago id="checkout-nombre" etiqueta="¿Quién recibe el pedido?" autoComplete="name" maxLength={100} placeholder="Nombre completo"
                value={nombre} onChange={(event) => { nuevoIntento(); setNombre(event.target.value); }}
                error={tocados.enviar && !nombreValido && 'Ingresa el nombre de quien recibe el pedido.'} />
            </DatosEntrega>
          </fieldset>
          <fieldset className="checkout-panel" disabled={fase === 'procesando'}>
            <legend>2. Pago</legend>
            <div className="checkout-panel__card">
              <TarjetaVisual form={form} marca={marca} campoActivo={campoActivo} />
              <TarjetasPrueba tarjetas={tarjetasPrueba} usar={usarTarjeta} />
            </div>
            <div className="checkout-panel__fields">
              <CampoTarjeta campo="numero" id="checkout-numero" etiqueta="Número de tarjeta" inputMode="numeric" placeholder="4242 4242 4242 4242" form={form} cambiar={cambiar} enfocar={setCampoActivo} salir={salir} error={mostrarError('numero')}>
                <span className="checkout-field__tag">{MARCAS[marca]?.nombre}</span>
              </CampoTarjeta>
              <CampoTarjeta campo="titular" id="checkout-titular" etiqueta="Titular" placeholder="Como aparece en la tarjeta" form={form} cambiar={cambiar} enfocar={setCampoActivo} salir={salir} error={mostrarError('titular')} />
              <CampoTarjeta campo="vencimiento" id="checkout-vence" className="is-half" etiqueta="Vence" inputMode="numeric" placeholder="MM/AA" form={form} cambiar={cambiar} enfocar={setCampoActivo} salir={salir} error={mostrarError('vencimiento')} />
              <CampoTarjeta campo="cvv" id="checkout-cvv" className="is-half" etiqueta="CVV" type="password" inputMode="numeric" placeholder={marca === 'amex' ? '1234' : '123'} form={form} cambiar={cambiar} enfocar={setCampoActivo} salir={salir} error={mostrarError('cvv')} />
            </div>
          </fieldset>
        </div>

        <aside className="checkout-summary" aria-labelledby="checkout-summary-title">
          <h2 id="checkout-summary-title">Resumen <small>{totalItemsCount} {totalItemsCount === 1 ? 'prenda' : 'prendas'}</small></h2>
          <ul>
            {cart.map((item) => (
              <li key={item.variante_id}>
                <div>
                  <strong>{item.name}</strong>
                  <span>Talla {item.size}{item.color ? ` · ${item.color}` : ''} · ×{item.quantity}</span>
                </div>
                <span>{dinero(item.subtotal)}</span>
              </li>
            ))}
          </ul>
          <div className="checkout-summary__total"><span>Total <small>envío para {TIPOS_ENVIO.find(({ valor }) => valor === envio.tipo_envio).etiqueta.toLowerCase()}, sin costo</small></span><strong>{dinero(totalAmount)}</strong></div>
          {error && (
            <div className="checkout-alert checkout-alert--error" role="alert">
              <strong>{error}</strong>
              {!reintentable && /stock/i.test(error) && <Link to="/" className="fashion-link-button">Revisar la bolsa</Link>}
            </div>
          )}
          <button type="submit" className="fashion-btn-primary checkout__submit" disabled={fase === 'procesando'}>
            {reintentable ? 'Reintentar pago' : `Pagar ${dinero(totalAmount)}`}
          </button>
          {tocados.enviar && !formularioValido && <p className="checkout-field-error" role="alert">Revisa los campos marcados en rojo.</p>}
          <p className="checkout-note">Solo guardamos la marca y los últimos 4 dígitos.</p>
        </aside>
      </form>

      {fase === 'procesando' && (
        <div className="checkout-processing" role="dialog" aria-modal="true" aria-labelledby="checkout-processing-title">
          <div className="checkout-processing__box">
            <div className="checkout-processing__spinner" aria-hidden="true" />
            <h2 id="checkout-processing-title">Procesando pago</h2>
            <ol>
              {PASOS_PROCESO.map((paso, i) => (
                <li key={paso} className={i < pasoProceso ? 'is-done' : i === pasoProceso ? 'is-current' : ''}>{paso}</li>
              ))}
            </ol>
            <p className="checkout-note">No cierres esta ventana.</p>
          </div>
        </div>
      )}
    </section>
  );
}
