// Composición de la aplicación: proveedores globales y tabla de rutas.
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import AuthProvider from '../features/auth/AuthProvider';
import RutaProtegida from '../features/auth/RutaProtegida';
import Login from '../features/auth/Login';
import Registro from '../features/auth/Registro';
import MisPedidos from '../features/orders/MisPedidos';
import ProductCatalog from '../features/catalog/ProductCatalog';
import ProductDetail from '../features/catalog/ProductDetail';
import AdminLayout from '../features/admin/AdminLayout';
import { SECCIONES } from '../features/admin/secciones';
import { PERMISOS } from '../features/auth/permisos';
import OrderTracking from '../features/orders/OrderTracking';
import Checkout from '../features/checkout/Checkout';
import StorefrontLayout from './StorefrontLayout';
import SoloTienda from './SoloTienda';
import './App.css';
import './Storefront.css';
import '../features/auth/Auth.css';

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
      <Routes>
        {/* Panel: marco propio, sin las páginas de la tienda. Cada ventana exige su permiso. */}
        <Route path="/admin" element={<div className="storefront fashion-store"><RutaProtegida permiso={PERMISOS.PANEL_ACCEDER}><AdminLayout /></RutaProtegida></div>}>
          {SECCIONES.map(({ ruta, permiso, Pagina }) => (
            <Route key={ruta} path={ruta} element={<RutaProtegida permiso={permiso}><Pagina /></RutaProtegida>} />
          ))}
          <Route path="/admin/pedidos/:id" element={<RutaProtegida permiso={PERMISOS.PEDIDOS_VER_TODOS}><OrderTracking enPanel /></RutaProtegida>} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Route>
        <Route element={<SoloTienda><StorefrontLayout /></SoloTienda>}>
          <Route path="/" element={<ProductCatalog />} />
          <Route path="/producto/:id" element={<ProductDetail />} />
          <Route path="/login" element={<Login />} />
          <Route path="/registro" element={<Registro />} />
          <Route path="/checkout" element={<RutaProtegida><Checkout /></RutaProtegida>} />
          <Route path="/mis-pedidos" element={<RutaProtegida><MisPedidos /></RutaProtegida>} />
          <Route path="/seguimiento/:id" element={<RutaProtegida><OrderTracking /></RutaProtegida>} />
        </Route>
      </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
