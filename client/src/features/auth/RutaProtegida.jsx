import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';

// Protege una ruta: sin sesión redirige a /login (y vuelve después de entrar);
// con sesión pero sin el permiso requerido muestra "acceso denegado".
export default function RutaProtegida({ permiso, children }) {
  const { usuario, puede } = useAuth();
  const location = useLocation();

  if (!usuario) {
    return <Navigate to="/login" replace state={{ desde: location.pathname + location.search }} />;
  }

  if (permiso && !puede(permiso)) {
    return (
      <section className="fashion-status" role="alert">
        <span className="fashion-eyebrow">Acceso denegado</span>
        <h1>No tienes acceso a esta sección.</h1>
        <p>Tu cuenta no tiene permisos para ver esta página.</p>
        <Link to="/" className="fashion-btn-outline">Volver a la colección</Link>
      </section>
    );
  }

  return children;
}
