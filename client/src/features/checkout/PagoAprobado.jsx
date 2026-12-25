import { Link } from 'react-router-dom';
import { MARCAS, dinero } from './tarjeta';

// Comprobante que se muestra cuando el pago simulado se aprueba.
export default function PagoAprobado({ resultado }) {
  const { pago, pedido } = resultado;
  return (
    <section className="checkout checkout--result" aria-labelledby="checkout-ok-title">
      <div className="checkout-result checkout-result--ok" role="status">
        <svg className="checkout-result__icon" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" /><path d="M15 27l7 7 15-16" /></svg>
        <span className="fashion-eyebrow">Pago aprobado · simulado</span>
        <h1 id="checkout-ok-title">¡Gracias por tu compra!</h1>
        <p>Tu pedido #{pedido?.id} fue confirmado. Te avisaremos cuando salga el repartidor, con el tiempo estimado.</p>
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
