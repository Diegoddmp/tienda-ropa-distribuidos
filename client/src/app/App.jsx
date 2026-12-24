// Composición de la aplicación: proveedores globales y tabla de rutas.
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import AuthProvider from '../features/auth/AuthProvider';
import RutaProtegida from '../features/auth/RutaProtegida';
import Login from '../features/auth/Login';
import Registro from '../features/auth/Registro';
import MisPedidos from '../features/orders/MisPedidos';
import ProductCatalog from '../features/catalog/ProductCatalog';
import ProductDetail from '../features/catalog/ProductDetail';
import AdminPanel from '../features/admin/AdminPanel';
import AdminCatalogo from '../features/admin/AdminCatalogo';
import OrderTracking from '../features/orders/OrderTracking';
import Checkout from '../features/checkout/Checkout';
import Observabilidad from '../features/observability/Observabilidad';
import StorefrontLayout from './StorefrontLayout';
import './App.css';
import './Storefront.css';
import '../features/auth/Auth.css';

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
