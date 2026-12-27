import { useAuth } from '../auth/AuthContext';
import MiniaturaPrenda from './MiniaturaPrenda';

export function ShoppingCart({
  cart,
  totalAmount,
  totalItemsCount,
  onUpdateQuantity,
  onRemoveFromCart,
  onCheckout,
  onContinueShopping,
}) {
  const { usuario } = useAuth();

  // El pago (simulado) y la confirmación del pedido ocurren en /checkout.
  const handleCheckout = (e) => {
    e.preventDefault();
    if (cart.length === 0) return;
    onCheckout?.();
  };

  return (
    <section className="fashion-cart">
      <header className="fashion-cart-heading">
        <h2 id="fashion-cart-title">Tu bolsa.</h2>
        <span className="fashion-cart-count">{totalItemsCount} {totalItemsCount === 1 ? 'prenda' : 'prendas'}</span>
      </header>

      {cart.length === 0 ? (
        <div className="fashion-cart-empty">
          <svg width="55" height="62" viewBox="0 0 56 64" fill="none" aria-hidden="true"><path d="M10 20h36l3 39H7l3-39Z" stroke="currentColor" strokeWidth="1.2"/><path d="M19 24V13a9 9 0 0 1 18 0v11" stroke="currentColor" strokeWidth="1.2"/></svg>
          <h3>Un espacio para tus favoritos.</h3>
          <p>Tu bolsa está vacía. Explora la colección y encuentra esa prenda que va contigo.</p>
          <button type="button" className="fashion-btn-primary" onClick={onContinueShopping}>Explorar la colección <span aria-hidden="true">↗</span></button>
        </div>
      ) : (
        <form onSubmit={handleCheckout} className="fashion-cart-form">
          <div className="fashion-cart-items" aria-label="Prendas en tu bolsa">
            {cart.map((item) => (
              <article key={item.variante_id} className="fashion-cart-item">
                <MiniaturaPrenda src={item.image} />
                <div className="fashion-cart-item-body">
                  <div className="fashion-cart-item-heading">
                    <h3>{item.name}</h3>
                    <button type="button" className="fashion-cart-remove" onClick={() => onRemoveFromCart(item.variante_id)} aria-label={`Quitar ${item.name} de la bolsa`} title="Quitar prenda">×</button>
                  </div>
                  <p className="fashion-cart-variant">
                    Talla <strong>{item.size}</strong>{item.color ? <> · <strong>{item.color}</strong></> : null}
                    <span className="fashion-cart-unit-price"> · ${item.price.toFixed(2)} c/u</span>
                  </p>
                  <div className="fashion-cart-item-bottom">
                    <div className="fashion-cart-quantity" role="group" aria-label={`Cantidad de ${item.name}`}>
                      <button type="button" onClick={() => onUpdateQuantity(item.variante_id, item.quantity - 1)} aria-label={`Reducir cantidad de ${item.name}`}>−</button>
                      <span aria-live="polite" aria-atomic="true">{item.quantity}</span>
                      <button type="button" onClick={() => onUpdateQuantity(item.variante_id, item.quantity + 1)} disabled={item.quantity >= item.stock} aria-label={`Aumentar cantidad de ${item.name}`}>+</button>
                    </div>
                    <p className="fashion-cart-subtotal"><span>Subtotal</span> ${item.subtotal.toFixed(2)}</p>
                  </div>
                  {item.quantity >= item.stock && <p className="fashion-cart-stock-note">Has alcanzado las unidades disponibles.</p>}
                </div>
              </article>
            ))}
          </div>

          {/* Fijo al pie del panel: el total y el botón de pago siempre a la vista. */}
          <div className="fashion-cart-checkout">
            {!usuario && (
              <div className="fashion-login-required" role="note">
                Para pagar necesitas iniciar sesión. Tu bolsa se conserva.
              </div>
            )}
            <p className="fashion-cart-help">Pago con tarjeta de prueba: no se realiza ningún cobro real.</p>

            <div className="fashion-cart-total"><span>Total</span><strong>${totalAmount.toFixed(2)}</strong></div>
            <button type="submit" className="fashion-btn-primary fashion-cart-submit">
              {usuario ? 'Continuar al pago' : 'Iniciar sesión para pagar'}<span aria-hidden="true">↗</span>
            </button>
            <button type="button" className="fashion-cart-continue" onClick={onContinueShopping}>← Seguir explorando</button>
          </div>
        </form>
      )}
    </section>
  );
}
