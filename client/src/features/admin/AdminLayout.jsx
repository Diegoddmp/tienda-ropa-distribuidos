// Marco propio del panel, separado de la tienda: menú lateral según los permisos, campana y la ventana actual.
import { startTransition, useEffect } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { etiquetaRol } from '../auth/permisos';
import CampanaAvisos from '../notifications/CampanaAvisos';
import { SECCIONES } from './secciones';
import { useOperacionTienda } from './useOperacionTienda';
import './AdminPanel.css';
import './AdminCatalogo.css';
import './AdminLayout.css';

export default function AdminLayout() {
  const { usuario, puede, cerrarSesion } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const operacion = useOperacionTienda();
  const { conectado, pedidos } = operacion;
  const porEnviar = pedidos.filter(({ estado }) => estado === 'preparando').length;
  const actual = SECCIONES.find(({ ruta }) => ruta === pathname);

  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  // En la misma transición: así la ruta protegida no alcanza a guardar esta página como destino.
  const salir = () => startTransition(() => {
    navigate('/login', { replace: true });
    cerrarSesion();
  });

  return (
    <div className="admin-marco">
      <aside className="admin-lateral">
        <p className="admin-lateral__marca">Lunaria<span>Administración</span></p>
        <nav aria-label="Ventanas del panel">
          {SECCIONES.filter(({ permiso }) => puede(permiso)).map(({ ruta, etiqueta }) => (
            <NavLink key={ruta} to={ruta} end={ruta === '/admin'}>
              {etiqueta}
              {ruta === '/admin/repartos' && porEnviar > 0 && <span className="admin-lateral__cuenta" aria-label={`${porEnviar} por enviar`}>{porEnviar}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="admin-lateral__cuenta-usuario">
          <strong title={usuario.correo}>{usuario.nombre}</strong><span>{etiquetaRol(usuario.rol)}</span>
          <button type="button" onClick={salir}>Cerrar sesión</button>
        </div>
      </aside>
      <main className="admin-panel admin-catalogo">
        <header className="admin-barra">
          {actual && <h1>{actual.etiqueta}</h1>}
          <span className={`admin-barra__conexion ${conectado ? 'is-conectado' : ''}`} role="status">{conectado ? 'En vivo' : 'Sin conexión'}</span>
          <CampanaAvisos key={usuario.id} vacio="Aquí verás las compras, los pedidos por enviar y las prendas por terminarse." />
        </header>
        <Outlet context={operacion} />
      </main>
    </div>
  );
}
