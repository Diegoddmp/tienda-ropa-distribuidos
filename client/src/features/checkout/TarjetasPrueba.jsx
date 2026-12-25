import { MARCAS } from './tarjeta';

// Lista plegada: se abre solo si hace falta, para no ocupar espacio en el formulario.
export default function TarjetasPrueba({ tarjetas, usar }) {
  return (
    <details className="checkout-testcards">
      <summary>Usar una tarjeta de prueba</summary>
      <div className="checkout-testcards__list">
        {tarjetas.map((t) => (
          <button key={t.numero} type="button" className={`checkout-testcard is-${t.resultado}`}
            onClick={(event) => { usar(t); event.currentTarget.closest('details').open = false; }}
            aria-label={`${MARCAS[t.marca]?.nombre} terminada en ${t.numero.slice(-4)}: ${t.descripcion}`}>
            <strong>{MARCAS[t.marca]?.nombre} ••{t.numero.slice(-4)}</strong>
            <span>{t.resultado === 'aprobado' ? 'Aprobada' : t.descripcion}</span>
          </button>
        ))}
      </div>
    </details>
  );
}
