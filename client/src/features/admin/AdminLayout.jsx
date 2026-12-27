// Marco propio del panel, separado de la tienda: menú lateral según los permisos, campana y la ventana actual.
import { startTransition, useEffect } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { etiquetaRol } from '../auth/permisos';
import CampanaAvisos from '../notifications/CampanaAvisos';
import MensajesTienda from '../mensajes/MensajesTienda';
import { PERMISOS } from '../auth/permisos';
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
  const { conectado } = operacion;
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
          {SECCIONES.filter(({ permiso }) => puede(permiso)).map(({ ruta, etiqueta, contar }) => (
            <NavLink key={ruta} to={ruta} end={ruta === '/admin'}>
              {etiqueta}
              {contar?.(operacion) > 0 && <span className="admin-lateral__cuenta">{contar(operacion)}</span>}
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
          <CampanaAvisos key={usuario.id} vacio="Aquí verás las compras, los repartos y las prendas por terminarse." />
        </header>
        <Outlet context={operacion} />
      </main>
      {/* Chat flotante con los clientes, en cualquier ventana del panel. */}
      {puede(PERMISOS.PEDIDOS_DESPACHAR) && <MensajesTienda conversaciones={operacion.conversaciones} pedidos={operacion.pedidos} />}
    </div>
  );
}
