// Campo del formulario de pago: etiqueta, entrada y error. El error solo ocupa lugar cuando existe.
export default function CampoPago({ id, etiqueta, error, className = '', children, ...entrada }) {
  const idError = `${id}-error`;
  return (
    <div className={`checkout-field ${className}`}>
      <label className="fashion-field-label" htmlFor={id}>{etiqueta}</label>
      <div className="checkout-field__input">
        <input id={id} className="fashion-field" autoComplete="off" aria-invalid={Boolean(error)} aria-describedby={idError} {...entrada} />
        {children}
      </div>
      <p id={idError} className="checkout-field-error" aria-live="polite">{error || ''}</p>
    </div>
  );
}
