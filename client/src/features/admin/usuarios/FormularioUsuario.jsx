import { etiquetaRol } from '../../auth/permisos';
import { AccionesFormulario } from '../AdminCatalogoFormularios';

export default function FormularioUsuario({ roles, ocupado, cerrar, guardar }) {
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      guardar(Object.fromEntries(new FormData(event.currentTarget)));
    }}>
      <fieldset className="admin-catalogo__formulario" disabled={ocupado}>
        <div className="admin-catalogo__columnas">
          <label>Nombre<input name="nombre" maxLength={100} required /></label>
          <label>Apellido<input name="apellido" maxLength={100} /></label>
        </div>
        <label>Correo<input name="correo" type="email" maxLength={180} autoComplete="off" required /></label>
        <label>Contraseña inicial (8 caracteres o más, con letras y números)
          <input name="password" type="password" minLength={8} autoComplete="new-password" required />
        </label>
        <label>Rol
          <select name="rol" defaultValue="" required>
            <option value="" disabled>Selecciona un rol</option>
            {roles.map(({ nombre, descripcion }) => <option key={nombre} value={nombre}>{etiquetaRol(nombre)} · {descripcion}</option>)}
          </select>
        </label>
        <AccionesFormulario ocupado={ocupado} cerrar={cerrar} />
      </fieldset>
    </form>
  );
}
