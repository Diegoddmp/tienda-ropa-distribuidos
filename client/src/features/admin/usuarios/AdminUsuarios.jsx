import { useEffect, useState } from 'react';
import { publicErrorMessage } from '../../../shared/api/apiError';
import { useAuth } from '../../auth/AuthContext';
import { etiquetaRol } from '../../auth/permisos';
import { DialogoCatalogo } from '../AdminCatalogoFormularios';
import FormularioUsuario from './FormularioUsuario';
import { cambiarEstadoUsuario, cambiarRolUsuario, crearUsuario, listarRoles, listarUsuarios } from './usuariosApi';

const FILTROS_INICIALES = { buscar: '', rol: '', activo: '', pagina: 1 };

function FilaUsuario({ usuario, roles, esPropio, ocupado, cambiarRol, cambiarEstado }) {
  return (
    <tr>
      <th scope="row">{usuario.nombre} {usuario.apellido}{esPropio && ' (tú)'}</th>
      <td>{usuario.correo}</td>
      <td>
        <select className="admin-panel__select" value={usuario.rol} disabled={esPropio || ocupado}
          aria-label={`Rol de ${usuario.correo}`} onChange={(event) => cambiarRol(usuario, event.target.value)}>
          {roles.map(({ nombre }) => <option key={nombre} value={nombre}>{etiquetaRol(nombre)}</option>)}
        </select>
      </td>
      <td>
        <span className={`admin-panel__badge ${usuario.activo ? 'admin-panel__stock--available' : 'admin-panel__badge--cancelado'}`}>
          {usuario.activo ? 'Activa' : 'Desactivada'}
        </span>
      </td>
      <td>
        <button type="button" disabled={esPropio || ocupado} onClick={() => cambiarEstado(usuario)}
          className={`admin-catalogo__boton${usuario.activo ? ' admin-catalogo__boton--peligro' : ''}`}>
          {usuario.activo ? 'Desactivar' : 'Activar'}
        </button>
      </td>
    </tr>
  );
}

export default function AdminUsuarios() {
  const { usuario: propio } = useAuth();
  const [filtros, setFiltros] = useState(FILTROS_INICIALES);
  const [revision, setRevision] = useState(0);
  const [listado, setListado] = useState(null);
  const [roles, setRoles] = useState([]);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [creando, setCreando] = useState(false);
  const [errorFormulario, setErrorFormulario] = useState('');

  useEffect(() => {
    const control = new AbortController();
    listarRoles(control.signal).then(setRoles).catch((err) => {
      if (!control.signal.aborted) setError(publicErrorMessage(err, 'No se pudieron cargar los roles.'));
    });
    return () => control.abort();
  }, []);

  // La espera breve evita una consulta por cada tecla de la búsqueda.
  useEffect(() => {
    const control = new AbortController();
    const espera = setTimeout(() => {
      listarUsuarios(filtros, control.signal).then(setListado).catch((err) => {
        if (!control.signal.aborted) setError(publicErrorMessage(err, 'No se pudieron cargar los usuarios.'));
      });
    }, 250);
    return () => { clearTimeout(espera); control.abort(); };
  }, [filtros, revision]);

  const filtrar = (cambio) => setFiltros((previos) => ({ ...previos, pagina: 1, ...cambio }));

  // Ejecuta un cambio, muestra su resultado y vuelve a consultar el listado.
  async function ejecutar(operacion, alFallar) {
    setOcupado(true);
    setError('');
    setAviso('');
    try {
      const { mensaje, usuario } = await operacion();
      setAviso(`${mensaje}: ${usuario.correo}.`);
      setRevision((previa) => previa + 1);
      return true;
    } catch (err) {
      alFallar(publicErrorMessage(err, 'No se pudo completar la operación. Revisa la conexión.'));
      return false;
    } finally {
      setOcupado(false);
    }
  }

  function cambiarRol(usuario, rol) {
    if (!window.confirm(`¿Cambiar el rol de ${usuario.correo} a ${etiquetaRol(rol)}? Tendrá que iniciar sesión otra vez.`)) return;
    ejecutar(() => cambiarRolUsuario(usuario.id, rol), setError);
  }

  function cambiarEstado(usuario) {
    if (usuario.activo && !window.confirm(`¿Desactivar la cuenta ${usuario.correo}? No podrá iniciar sesión hasta que la actives de nuevo.`)) return;
    ejecutar(() => cambiarEstadoUsuario(usuario.id, !usuario.activo), setError);
  }

  async function guardar(datos) {
    setErrorFormulario('');
    if (await ejecutar(() => crearUsuario(datos), setErrorFormulario)) setCreando(false);
  }

  const paginas = listado ? Math.max(1, Math.ceil(listado.total / listado.limite)) : 1;

  return (
    <>
      {aviso && <div className="admin-panel__notification" role="status">{aviso}</div>}
      {error && <div className="admin-panel__notification admin-panel__notification--error" role="alert">{error}</div>}

      <section className="admin-panel__section" aria-labelledby="usuarios-titulo">
        <div className="admin-panel__section-header">
          <div>
            <h2 className="admin-panel__section-title" id="usuarios-titulo">Usuarios</h2>
            <p>Un cambio de rol o de estado se aplica de inmediato.</p>
          </div>
          <button type="button" className="admin-catalogo__boton admin-catalogo__boton--principal" disabled={!roles.length}
            onClick={() => { setErrorFormulario(''); setCreando(true); }}>Nuevo usuario</button>
        </div>
        <div className="admin-catalogo__formulario admin-panel__filtros" role="search">
          <label>Buscar<input type="search" value={filtros.buscar} maxLength={100} placeholder="Nombre o correo"
            onChange={(event) => filtrar({ buscar: event.target.value })} /></label>
          <label>Rol
            <select value={filtros.rol} onChange={(event) => filtrar({ rol: event.target.value })}>
              <option value="">Todos</option>
              {roles.map(({ nombre }) => <option key={nombre} value={nombre}>{etiquetaRol(nombre)}</option>)}
            </select>
          </label>
          <label>Estado
            <select value={filtros.activo} onChange={(event) => filtrar({ activo: event.target.value })}>
              <option value="">Todos</option>
              <option value="true">Activas</option>
              <option value="false">Desactivadas</option>
            </select>
          </label>
        </div>
        <div className="admin-panel__table-scroll" role="region" tabIndex={0} aria-label="Tabla de usuarios">
          <table className="admin-panel__table admin-catalogo__tabla">
            <thead><tr>{['Nombre', 'Correo', 'Rol', 'Cuenta', 'Acción'].map((titulo) => <th key={titulo} scope="col">{titulo}</th>)}</tr></thead>
            <tbody>
              {!listado && !error && <tr><td colSpan={5}>Cargando usuarios…</td></tr>}
              {listado?.usuarios.length === 0 && <tr><td colSpan={5}>Ningún usuario coincide con la búsqueda.</td></tr>}
              {listado?.usuarios.map((usuario) => (
                <FilaUsuario key={usuario.id} usuario={usuario} roles={roles} esPropio={usuario.id === propio.id}
                  ocupado={ocupado} cambiarRol={cambiarRol} cambiarEstado={cambiarEstado} />
              ))}
            </tbody>
          </table>
        </div>
        {listado && (
          <div className="admin-panel__section-header">
            <span className="admin-panel__count">{listado.total} usuarios · página {listado.pagina} de {paginas}</span>
            <div className="admin-catalogo__acciones">
              <button type="button" className="admin-catalogo__boton" disabled={filtros.pagina <= 1}
                onClick={() => filtrar({ pagina: filtros.pagina - 1 })}>Anterior</button>
              <button type="button" className="admin-catalogo__boton" disabled={filtros.pagina >= paginas}
                onClick={() => filtrar({ pagina: filtros.pagina + 1 })}>Siguiente</button>
            </div>
          </div>
        )}
      </section>

      {creando && (
        <DialogoCatalogo titulo="Nuevo usuario" ocupado={ocupado} error={errorFormulario} cerrar={() => setCreando(false)}>
          <FormularioUsuario roles={roles} ocupado={ocupado} cerrar={() => setCreando(false)} guardar={guardar} />
        </DialogoCatalogo>
      )}
    </>
  );
}
