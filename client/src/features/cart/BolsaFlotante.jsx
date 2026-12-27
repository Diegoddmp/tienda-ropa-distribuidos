// Bolsa siempre visible: flota en la esquina inferior derecha con las prendas y el total,
// para no tener que subir al encabezado. Abre el mismo panel de la bolsa.
export default function BolsaFlotante({ totalItemsCount, totalAmount, abierta, onAbrir }) {
  const prendas = `${totalItemsCount} ${totalItemsCount === 1 ? 'prenda' : 'prendas'}`;
  return (
    <button
      type="button"
      className="fashion-bolsa-flotante"
      onClick={onAbrir}
      aria-expanded={abierta}
      aria-label={`Ver tu bolsa: ${prendas}, total $${totalAmount.toFixed(2)}`}
    >
      <span className="fashion-bolsa-flotante__icono" aria-hidden="true">
        <svg width="20" height="22" viewBox="0 0 24 26" fill="none"><path d="M4 8h16l1 16H3L4 8Z" stroke="currentColor" strokeWidth="1.4"/><path d="M8 10V6a4 4 0 0 1 8 0v4" stroke="currentColor" strokeWidth="1.4"/></svg>
        {/* La clave cambia con la cantidad: así la animación se repite en cada prenda agregada. */}
        <span key={totalItemsCount} className="fashion-bolsa-flotante__cantidad">{totalItemsCount}</span>
      </span>
      <span className="fashion-bolsa-flotante__texto" aria-hidden="true">
        <span>Tu bolsa · {prendas}</span>
        <strong>${totalAmount.toFixed(2)}</strong>
      </span>
      <span className="fashion-bolsa-flotante__ver" aria-hidden="true">Ver bolsa</span>
    </button>
  );
}
