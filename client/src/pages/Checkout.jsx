import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { apiFetch } from '../services/api';
import {
  MARCAS, TARJETAS_PRUEBA_RESPALDO, detectarMarca, formatearNumero, formatearVencimiento,
  numeroEnTarjeta, soloDigitos, validarFormulario,
} from '../services/tarjeta';
import './Checkout.css';

const PASOS_PROCESO = ['Validando la tarjeta de prueba', 'Autorizando el pago simulado', 'Registrando tu pedido'];
const ETIQUETA_RESULTADO = { aprobado: 'Aprobada', rechazado: 'Rechazada' };
const FORM_VACIO = { numero: '', titular: '', vencimiento: '', cvv: '' };

function dinero(valor) {
  return `$${Number(valor || 0).toFixed(2)}`;
}

function vencimientoDemo() {
  const d = new Date();
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String((d.getFullYear() + 3) % 100).padStart(2, '0')}`;
}

function LogoMarca({ marca }) {
  if (marca === 'mastercard') {
    return (
      <svg className="pay-card__logo" viewBox="0 0 48 30" aria-label="Mastercard" role="img">
        <circle cx="18" cy="15" r="11" fill="#eb5b2c" opacity=".92" />
        <circle cx="30" cy="15" r="11" fill="#f4a33a" opacity=".88" />
      </svg>
    );
  }
  if (marca === 'amex') return <span className="pay-card__logo pay-card__logo--text" aria-label="American Express">AMEX</span>;
  if (marca === 'visa') return <span className="pay-card__logo pay-card__logo--visa" aria-label="Visa">VISA</span>;
  return <span className="pay-card__logo pay-card__logo--text" aria-hidden="true">••••</span>;
}

// Tarjeta visual que refleja lo que se escribe y gira al editar el CVV.
function TarjetaVisual({ form, marca, campoActivo }) {
  const volteada = campoActivo === 'cvv';
  return (
    <div className={`pay-card pay-card--${marca || 'generica'} ${volteada ? 'is-flipped' : ''}`} aria-hidden="true">
      <div className="pay-card__inner">
        <div className="pay-card__face pay-card__front">
          <div className="pay-card__top">
            <svg className="pay-card__chip" viewBox="0 0 40 30"><rect x="1" y="1" width="38" height="28" rx="5" fill="#d9c08a" stroke="#b59a5f" /><path d="M1 10h12M1 20h12M27 10h12M27 20h12M13 1v28M27 1v28" stroke="#b59a5f" strokeWidth="1" fill="none" /></svg>
            <span className="pay-card__sim">SIMULADA</span>
            <LogoMarca marca={marca} />
          </div>
          <div className={`pay-card__number ${campoActivo === 'numero' ? 'is-active' : ''}`}>{numeroEnTarjeta(form.numero)}</div>
          <div className="pay-card__bottom">
            <div className={campoActivo === 'titular' ? 'is-active' : ''}>
              <small>Titular</small>
              <strong>{form.titular.trim().toUpperCase() || 'NOMBRE Y APELLIDO'}</strong>
            </div>
            <div className={campoActivo === 'vencimiento' ? 'is-active' : ''}>
              <small>Vence</small>
              <strong>{form.vencimiento || 'MM/AA'}</strong>
            </div>
          </div>
        </div>
        <div className="pay-card__face pay-card__back">
          <div className="pay-card__stripe" />
          <div className="pay-card__signature">
            <span>{form.titular.trim() || 'Firma autorizada'}</span>
            <strong className="is-active">{form.cvv ? '•'.repeat(form.cvv.length) : (marca === 'amex' ? '••••' : '•••')}</strong>
          </div>
          <p>Tarjeta de prueba. Ningún cargo es real.</p>
        </div>
      </div>
    </div>
  );
}

export default function Checkout() {
  const { cart, totalAmount, totalItemsCount, clearCart, onOrderPaid } = useOutletContext();
  const { usuario } = useAuth();
  const navigate = useNavigate();

  const [nombre, setNombre] = useState(() => (usuario ? `${usuario.nombre} ${usuario.apellido || ''}`.trim() : ''));
  const [form, setForm] = useState(FORM_VACIO);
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
  const formularioValido = nombreValido && Object.keys(errores).length === 0;

  useEffect(() => {
    let activo = true;
    apiFetch('/api/pagos/tarjetas-prueba')
      .then((r) => (r.ok ? r.json() : null))
      .then((datos) => { if (activo && Array.isArray(datos?.tarjetas)) setTarjetasPrueba(datos.tarjetas); })
      .catch(() => {});
    return () => { activo = false; };
  }, []);

  const cambiar = (campo, valor) => {
    setError('');
    setReintentable(false);
    claveRef.current = null; // datos nuevos → intento nuevo
    setForm((prev) => {
      if (campo === 'numero') return { ...prev, numero: formatearNumero(valor) };
      if (campo === 'vencimiento') return { ...prev, vencimiento: formatearVencimiento(valor, prev.vencimiento) };
      if (campo === 'cvv') return { ...prev, cvv: soloDigitos(valor).slice(0, MARCAS[detectarMarca(prev.numero)]?.cvv || 4) };
      return { ...prev, [campo]: valor.slice(0, 100) };
    });
  };

  const usarTarjeta = (tarjeta) => {
    claveRef.current = null;
    setError('');
    setReintentable(false);
    setForm({
      numero: formatearNumero(tarjeta.numero),
      titular: form.titular || nombre || 'Cliente de Prueba',
      vencimiento: vencimientoDemo(),
      cvv: tarjeta.marca === 'amex' ? '1234' : '123',
    });
    setTocados({});
  };

  const mostrarError = (campo) => (tocados[campo] || tocados.enviar) && errores[campo];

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
        apiFetch('/api/pagos/checkout', {
          method: 'POST',
          headers: { 'Idempotency-Key': claveRef.current },
          body: {
            nombre_cliente: nombre.trim(),
            items: cart.map((item) => ({ variante_id: item.variante_id, cantidad: item.quantity })),
            tarjeta: { numero: soloDigitos(form.numero), titular: form.titular.trim(), vencimiento: form.vencimiento, cvv: form.cvv },
          },
        }),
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

  // ---------- Resultado aprobado ----------
  if (fase === 'aprobado' && resultado) {
    const { pago, pedido } = resultado;
    return (
      <section className="checkout checkout--result" aria-labelledby="checkout-ok-title">
        <div className="checkout-result checkout-result--ok" role="status">
          <svg className="checkout-result__icon" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" /><path d="M15 27l7 7 15-16" /></svg>
          <span className="fashion-eyebrow">Pago aprobado · simulado</span>
          <h1 id="checkout-ok-title">¡Gracias por tu compra!</h1>
          <p>Tu pedido #{pedido?.id} fue confirmado y ya lo estamos preparando.</p>
          <dl className="checkout-receipt">
            <div><dt>Referencia</dt><dd>{pago?.referencia}</dd></div>
            <div><dt>Pedido</dt><dd>#{pedido?.id}</dd></div>
            <div><dt>Tarjeta</dt><dd>{MARCAS[pago?.marca]?.nombre || 'Tarjeta'} •••• {pago?.ultimos4}</dd></div>
            <div><dt>Fecha</dt><dd>{pago?.creado_en ? new Date(pago.creado_en).toLocaleString() : '—'}</dd></div>
            <div className="checkout-receipt__total"><dt>Total pagado</dt><dd>{dinero(pago?.monto)} <small>{pago?.moneda}</small></dd></div>
          </dl>
          {resultado.repetido && <p className="checkout-note">Este pago ya se había procesado: no se realizó un segundo cobro.</p>}
          <p className="checkout-note">Pago de demostración: no se movió dinero real.</p>
          <div className="checkout-result__actions">
            <Link to={`/seguimiento/${pedido?.id}`} className="fashion-btn-primary">Ver seguimiento <span aria-hidden="true">↗</span></Link>
            <Link to="/" className="fashion-btn-outline">Seguir comprando</Link>
          </div>
        </div>
      </section>
    );
  }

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
        <div>
          <span className="fashion-eyebrow"><Link to="/">Colección</Link> / Bolsa / Pago</span>
          <h1 id="checkout-title">Finaliza tu compra.</h1>
        </div>
        <p className="checkout__badge" role="note">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3Z" /><path d="M8.5 12.2l2.3 2.3 4.7-4.8" /></svg>
          Pago simulado · sin dinero real
        </p>
      </header>

      {fase === 'rechazado' && resultado && (
        <div className="checkout-alert checkout-alert--error" role="alert">
          <strong>{resultado.message || 'Pago rechazado'}</strong>
          <span>{resultado.detail} Tarjeta •••• {resultado.pago?.ultimos4} · Referencia {resultado.pago?.referencia}</span>
          <button type="button" className="fashion-link-button" onClick={() => { setFase('formulario'); setResultado(null); }}>Probar con otra tarjeta</button>
        </div>
      )}

      <div className="checkout__grid">
        <form className="checkout__form" onSubmit={pagar} noValidate aria-busy={fase === 'procesando'}>
          <fieldset className="checkout-step" disabled={fase === 'procesando'}>
            <legend><span className="checkout-step__num">1</span> Entrega</legend>
            <label className="fashion-field-label" htmlFor="checkout-nombre">Nombre de quien recibe <span aria-hidden="true">*</span></label>
            <input id="checkout-nombre" className="fashion-field" autoComplete="name" value={nombre} maxLength={100}
              aria-invalid={Boolean(tocados.enviar && !nombreValido)} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre completo" />
            {tocados.enviar && !nombreValido && <p className="checkout-field-error">Ingresa el nombre de quien recibe el pedido.</p>}
          </fieldset>

          <fieldset className="checkout-step" disabled={fase === 'procesando'}>
            <legend><span className="checkout-step__num">2</span> Pago con tarjeta</legend>

            <div className="checkout-card-inline"><TarjetaVisual form={form} marca={marca} campoActivo={campoActivo} /></div>

            <label className="fashion-field-label" htmlFor="checkout-numero">Número de tarjeta</label>
            <div className="checkout-input-brand">
              <input id="checkout-numero" className="fashion-field" inputMode="numeric" autoComplete="off" placeholder="4242 4242 4242 4242"
                value={form.numero} onChange={(e) => cambiar('numero', e.target.value)}
                onFocus={() => setCampoActivo('numero')} onBlur={() => { setCampoActivo(null); setTocados((p) => ({ ...p, numero: true })); }}
                aria-invalid={Boolean(mostrarError('numero'))} aria-describedby="checkout-numero-error" />
              <span className="checkout-input-brand__tag">{marca ? MARCAS[marca].nombre : ''}</span>
            </div>
            <p id="checkout-numero-error" className="checkout-field-error" aria-live="polite">{mostrarError('numero') || ''}</p>

            <label className="fashion-field-label" htmlFor="checkout-titular">Nombre del titular</label>
            <input id="checkout-titular" className="fashion-field" autoComplete="off" placeholder="Como aparece en la tarjeta"
              value={form.titular} onChange={(e) => cambiar('titular', e.target.value)}
              onFocus={() => setCampoActivo('titular')} onBlur={() => { setCampoActivo(null); setTocados((p) => ({ ...p, titular: true })); }}
              aria-invalid={Boolean(mostrarError('titular'))} aria-describedby="checkout-titular-error" />
            <p id="checkout-titular-error" className="checkout-field-error" aria-live="polite">{mostrarError('titular') || ''}</p>

            <div className="checkout-row">
              <div>
                <label className="fashion-field-label" htmlFor="checkout-vence">Vencimiento</label>
                <input id="checkout-vence" className="fashion-field" inputMode="numeric" autoComplete="off" placeholder="MM/AA"
                  value={form.vencimiento} onChange={(e) => cambiar('vencimiento', e.target.value)}
                  onFocus={() => setCampoActivo('vencimiento')} onBlur={() => { setCampoActivo(null); setTocados((p) => ({ ...p, vencimiento: true })); }}
                  aria-invalid={Boolean(mostrarError('vencimiento'))} aria-describedby="checkout-vence-error" />
                <p id="checkout-vence-error" className="checkout-field-error" aria-live="polite">{mostrarError('vencimiento') || ''}</p>
              </div>
              <div>
                <label className="fashion-field-label" htmlFor="checkout-cvv">CVV</label>
                <input id="checkout-cvv" className="fashion-field" inputMode="numeric" autoComplete="off" placeholder={marca === 'amex' ? '1234' : '123'}
                  type="password" value={form.cvv} onChange={(e) => cambiar('cvv', e.target.value)}
                  onFocus={() => setCampoActivo('cvv')} onBlur={() => { setCampoActivo(null); setTocados((p) => ({ ...p, cvv: true })); }}
                  aria-invalid={Boolean(mostrarError('cvv'))} aria-describedby="checkout-cvv-error" />
                <p id="checkout-cvv-error" className="checkout-field-error" aria-live="polite">{mostrarError('cvv') || ''}</p>
              </div>
            </div>
            <p className="checkout-note">No guardamos el número completo ni el CVV: solo la marca y los últimos 4 dígitos.</p>
            <div className="checkout-testcards">
              <p id="checkout-testcards-help">Tarjetas de prueba: toca una para completarla.</p>
              <div className="checkout-testcards__list" role="group" aria-describedby="checkout-testcards-help">
                {tarjetasPrueba.map((t) => (
                  <button key={t.numero} type="button" className={`checkout-testcard is-${t.resultado}`} onClick={() => usarTarjeta(t)}
                    aria-label={`${MARCAS[t.marca]?.nombre} terminada en ${t.numero.slice(-4)}: ${t.descripcion}`}>
                    <span className="checkout-testcard__brand">{MARCAS[t.marca]?.nombre}</span>
                    <span className="checkout-testcard__num">•••• {t.numero.slice(-4)}</span>
                    <span className="checkout-testcard__result">{t.resultado === 'aprobado' ? ETIQUETA_RESULTADO.aprobado : t.descripcion}</span>
                  </button>
                ))}
              </div>
            </div>

          </fieldset>

          {error && (
            <div className="checkout-alert checkout-alert--error" role="alert">
              <strong>{error}</strong>
              {!reintentable && /stock/i.test(error) && <Link to="/" className="fashion-link-button">Revisar la bolsa</Link>}
            </div>
          )}

          <button type="submit" className="fashion-btn-primary checkout__submit" disabled={fase === 'procesando'}>
            {reintentable ? 'Reintentar pago' : `Pagar ${dinero(totalAmount)}`} <span aria-hidden="true">↗</span>
          </button>
        </form>

        <div className="checkout-aside">
        <div className="checkout-card-aside"><TarjetaVisual form={form} marca={marca} campoActivo={campoActivo} /></div>
        <aside className="checkout-summary" aria-labelledby="checkout-summary-title">
          <h2 id="checkout-summary-title">Resumen</h2>
          <p className="checkout-summary__count">{totalItemsCount} {totalItemsCount === 1 ? 'prenda' : 'prendas'}</p>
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
          <div className="checkout-summary__line"><span>Subtotal</span><span>{dinero(totalAmount)}</span></div>
          <div className="checkout-summary__line"><span>Envío</span><span>Sin costo</span></div>
          <div className="checkout-summary__total"><span>Total</span><strong>{dinero(totalAmount)}</strong></div>
          <p className="checkout-note">El total definitivo se calcula en el servidor con los precios vigentes.</p>
        </aside>
        </div>
      </div>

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
