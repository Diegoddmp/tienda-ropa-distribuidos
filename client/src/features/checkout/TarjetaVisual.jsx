import { numeroEnTarjeta } from './tarjeta';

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
export default function TarjetaVisual({ form, marca, campoActivo }) {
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
