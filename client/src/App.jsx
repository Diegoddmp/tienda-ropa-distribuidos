import { startTransition, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import AuthProvider from './auth/AuthProvider';
import { useAuth } from './auth/AuthContext';
import RutaProtegida from './auth/RutaProtegida';
import Login from './pages/Login';
import Registro from './pages/Registro';
import MisPedidos from './pages/MisPedidos';
import ProductCatalog from './components/ProductCatalog';
import ProductDetail from './pages/productDetail';
import AdminPanel from './components/AdminPanel';
import AdminCatalogo from './pages/AdminCatalogo';
import { ShoppingCart } from './components/ShoppingCart';
import CartDrawer from './components/CartDrawer';
import OrderTracking from './pages/OrderTracking';
import Checkout from './pages/Checkout';
import Observabilidad from './pages/Observabilidad';
import { forgetTrackedOrder, readTrackedOrder, rememberTrackedOrder } from './services/orderTracking';
import { useCart } from './hooks/useCart';
import './App.css';
import './Storefront.css';
import './pages/Auth.css';

function StorefrontLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const isAdmin = location.pathname.startsWith('/admin');
  const { usuario, esAdmin, cerrarSesion } = useAuth();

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

  useEffect(() => {
    if (!location.hash) window.scrollTo(0, 0);
  }, [location.pathname, location.hash]);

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
          <Link to="/" aria-current={location.pathname === '/' ? 'page' : undefined}>Colección</Link>
          <Link to={isAdmin ? '/admin' : '/#catalogo'} aria-current={isAdmin ? 'page' : undefined}>{isAdmin ? 'Administración' : 'Explorar prendas'}</Link>
          {usuario && <Link to="/mis-pedidos" aria-current={location.pathname === '/mis-pedidos' ? 'page' : undefined}>Mis pedidos</Link>}
        </nav>
        <div className="fashion-header-actions">
          {esAdmin && <Link to={isAdmin ? '/' : '/admin'} className="fashion-admin-link">{isAdmin ? 'Ver tienda ↗' : 'Panel Admin'}</Link>}
          {usuario ? (
            <div className="fashion-user">
              <span className="fashion-user-name" title={usuario.correo}>Hola, {usuario.nombre}</span>
              {esAdmin && <span className="fashion-user-role">Admin</span>}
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

      {/* Contenido principal con acceso a la función addToCart para las rutas hijas */}
      <main className="fashion-main">
        <Outlet context={{ addToCart, openCart: () => setIsCartOpen(true), trackingOrderId, cart, totalAmount, totalItemsCount, clearCart, onOrderPaid: handleOrderPaid }} />
      </main>
      <footer className="fashion-footer">
        <Link to="/" className="fashion-footer-brand">Lunaria</Link>
        <p>Tu estilo. Tu forma de llevarlo.</p>
        <Link to="/">Volver al catálogo <span aria-hidden="true">↗</span></Link>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
      <Routes>
        <Route element={<StorefrontLayout />}>
          <Route path="/" element={<ProductCatalog />} />
          <Route path="/producto/:id" element={<ProductDetail />} />
          <Route path="/login" element={<Login />} />
          <Route path="/registro" element={<Registro />} />
          {/* Rutas protegidas: sin sesión redirigen a /login; /admin además exige rol. */}
          <Route path="/admin" element={<RutaProtegida rol="administrador"><AdminPanel /></RutaProtegida>} />
          <Route path="/admin/catalogo" element={<RutaProtegida rol="administrador"><AdminCatalogo /></RutaProtegida>} />
          <Route path="/admin/observabilidad" element={<RutaProtegida rol="administrador"><Observabilidad /></RutaProtegida>} />
          <Route path="/checkout" element={<RutaProtegida><Checkout /></RutaProtegida>} />
          <Route path="/mis-pedidos" element={<RutaProtegida><MisPedidos /></RutaProtegida>} />
          <Route path="/seguimiento/:id" element={<RutaProtegida><OrderTracking /></RutaProtegida>} />
        </Route>
      </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
