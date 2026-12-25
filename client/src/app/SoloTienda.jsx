import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext';
import { PERMISOS } from '../features/auth/permisos';

// La tienda es para clientes y visitantes: el administrador trabaja solo en su panel.
export default function SoloTienda({ children }) {
  const { puede } = useAuth();
  const { pathname } = useLocation();
  // /login y /registro redirigen por su cuenta al terminar de entrar.
  if (!puede(PERMISOS.PANEL_ACCEDER) || pathname === '/login' || pathname === '/registro') return children;
  const pedido = pathname.match(/^\/seguimiento\/(\d+)$/)?.[1];
  return <Navigate to={pedido ? `/admin/pedidos/${pedido}` : '/admin'} replace />;
}
