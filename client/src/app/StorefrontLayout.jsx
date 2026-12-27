// Layout principal de la tienda: encabezado, bolsa, contenido de cada ruta y pie de página.
import { startTransition, useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext';
import { ShoppingCart } from '../features/cart/ShoppingCart';
import CartDrawer from '../features/cart/CartDrawer';
import BolsaFlotante from '../features/cart/BolsaFlotante';
import MensajesCliente from '../features/mensajes/MensajesCliente';
import CampanaAvisos from '../features/notifications/CampanaAvisos';
import { PUBLICOS, publicoValido } from '../features/catalog/publicos';
import { useCart } from '../features/cart/useCart';
import { forgetTrackedOrder, readTrackedOrder, rememberTrackedOrder } from '../features/orders/trackedOrderStorage';

export default function StorefrontLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { usuario, cerrarSesion } = useAuth();

  const {
    cart,
    addToCart,
    updateQuantity,
    removeFromCart,
    clearCart,
    totalAmount,
    totalItemsCount,
  } = useCart();

  const [isCartOpen, setIsCartOpen] = useState(false);
  // NUEVO: referencia local, obtenida únicamente de la respuesta de una compra exitosa.
  const [trackingOrderId, setTrackingOrderId] = useState(readTrackedOrder);

  // La bolsa y el último pedido pertenecen a quien tenía la sesión: se descartan al cerrar
  // sesión (también si vence) o al entrar otra cuenta. Lo agregado sin sesión se conserva
  // al iniciar sesión. Se ajusta durante el render, sin efecto, al cambiar el usuario.
  const usuarioId = usuario?.id ?? null;
  const [usuarioAnterior, setUsuarioAnterior] = useState(usuarioId);
  if (usuarioId !== usuarioAnterior) {
    setUsuarioAnterior(usuarioId);
    if (usuarioAnterior !== null) {
      clearCart();
      setIsCartOpen(false);
      setTrackingOrderId(forgetTrackedOrder());
    }
  }

  const publicoActivo = location.pathname === '/' ? publicoValido(new URLSearchParams(location.search).get('publico')) : '';

  useEffect(() => {
    if (!location.hash) window.scrollTo(0, 0);
  }, [location.pathname, location.search, location.hash]);

  // El pago confirmado en /checkout habilita el seguimiento de ese pedido.
  const handleOrderPaid = (pedido) => {
    if (pedido?.id) setTrackingOrderId(rememberTrackedOrder(pedido.id));
  };

  const goToCheckout = () => {
    setIsCartOpen(false);
    if (!usuario) {
      navigate('/login', { state: { desde: '/checkout' } });
      return;
    }
    navigate('/checkout');
  };

  return (
    <div className="storefront fashion-store">
      <header className="fashion-header">
        <Link to="/" className="fashion-wordmark" aria-label="Lunaria, inicio">
          Lunaria
        </Link>
        <nav className="fashion-nav" aria-label="Navegación principal">
          <Link to="/" aria-current={location.pathname === '/' && !publicoActivo ? 'page' : undefined}>Colección</Link>
          <Link to="/#catalogo">Explorar prendas</Link>
          {PUBLICOS.map((p) => <Link key={p.id} to={`/?publico=${p.id}`} aria-current={publicoActivo === p.id ? 'page' : undefined}>{p.etiqueta}</Link>)}
          {usuario && <Link to="/mis-pedidos" aria-current={location.pathname === '/mis-pedidos' ? 'page' : undefined}>Mis pedidos</Link>}
        </nav>
        <div className="fashion-header-actions">
          {usuario ? (
            <div className="fashion-user">
              <span className="fashion-user-name" title={usuario.correo}>Hola, {usuario.nombre}</span>
              <button type="button" className="fashion-link-button" onClick={() => {
                // Navegar y cerrar sesión en la misma transición: así la ruta protegida actual
                // no alcanza a redirigir al login (React Router 7 navega dentro de una transición).
                startTransition(() => {
                  navigate('/', { replace: true });
                  cerrarSesion();
                });
              }}>Cerrar sesión</button>
            </div>
          ) : (
            <Link to="/login" state={{ desde: location.pathname }} className="fashion-admin-link">Iniciar sesión</Link>
          )}
          {usuario && <CampanaAvisos key={usuario.id} vacio="Aquí verás cómo avanza cada pedido hasta llegar a tu casa." />}
          <button type="button" className="fashion-bag" onClick={() => setIsCartOpen(!isCartOpen)} aria-expanded={isCartOpen} aria-label={`Abrir bolsa, ${totalItemsCount} artículos`}>
            <svg width="19" height="22" viewBox="0 0 24 26" fill="none" aria-hidden="true"><path d="M4 8h16l1 16H3L4 8Z" stroke="currentColor" strokeWidth="1.3"/><path d="M8 10V6a4 4 0 0 1 8 0v4" stroke="currentColor" strokeWidth="1.3"/></svg>
            <span>Bolsa</span><span className="fashion-bag-count">{totalItemsCount}</span>
          </button>
        </div>
      </header>

      {isCartOpen && (
        <CartDrawer onClose={() => setIsCartOpen(false)}>
          <ShoppingCart
            cart={cart}
            totalAmount={totalAmount}
            totalItemsCount={totalItemsCount}
            onUpdateQuantity={updateQuantity}
            onRemoveFromCart={removeFromCart}
            onCheckout={goToCheckout}
            onContinueShopping={() => { setIsCartOpen(false); navigate('/'); }}
          />
        </CartDrawer>
      )}

      {/* En el checkout no hace falta: ahí ya está el resumen de la compra. */}
      {location.pathname !== '/checkout' && !isCartOpen && (
        <BolsaFlotante
          totalItemsCount={totalItemsCount}
          totalAmount={totalAmount}
          abierta={isCartOpen}
          onAbrir={() => setIsCartOpen(true)}
        />
      )}

      {/* Chat con la tienda, flotando encima de la bolsa. */}
      {usuario && <MensajesCliente key={`m${usuario.id}`} conBolsa={location.pathname !== '/checkout' && !isCartOpen} />}

      {/* Contenido principal con acceso a la función addToCart para las rutas hijas */}
      <main className="fashion-main">
        <Outlet context={{ addToCart, openCart: () => setIsCartOpen(true), trackingOrderId, cart, totalAmount, totalItemsCount, clearCart, onOrderPaid: handleOrderPaid }} />
      </main>
      <footer className="fashion-footer">
        <Link to="/" className="fashion-footer-brand">Lunaria</Link>
        <p>Tu estilo. Tu forma de llevarlo.<br />Compras las 24 horas · Entregas en Quito de lunes a sábado, 08:00 a 16:00 · Servicio exprés en menos de 1 hora, de 09:00 a 15:00.</p>
        <Link to="/">Volver al catálogo <span aria-hidden="true">↗</span></Link>
      </footer>
    </div>
  );
}
