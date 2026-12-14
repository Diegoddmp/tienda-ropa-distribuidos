import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';

// Protege una ruta: sin sesión redirige a /login (y vuelve después de entrar);
// con sesión pero sin el rol requerido muestra "acceso denegado".
export default function RutaProtegida({ rol, children }) {
  const { usuario } = useAuth();
  const location = useLocation();

  if (!usuario) {
    return <Navigate to="/login" replace state={{ desde: location.pathname + location.search }} />;
  }

  if (rol && usuario.rol !== rol) {
    return (
      <section className="fashion-status" role="alert">
        <span className="fashion-eyebrow">Acceso denegado</span>
        <h1>Esta sección es solo para administradores.</h1>
        <p>Tu cuenta no tiene permisos para ver esta página.</p>
        <Link to="/" className="fashion-btn-outline">Volver a la colección</Link>
      </section>
    );
  }

  return children;
}
