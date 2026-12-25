import { useState } from 'react';
import { publicErrorMessage } from '../../../shared/api/apiError';
import { AccionesFormulario, DialogoCatalogo } from '../AdminCatalogoFormularios';
import { ESTADOS_REPARTIDOR } from './estados';
import { guardarRepartidor } from './repartosApi';
import { useRepartos } from './useRepartos';
import './Repartos.css';

const CAMPOS = [
  { nombre: 'nombre', etiqueta: 'Nombre', maximo: 80 },
  { nombre: 'vehiculo', etiqueta: 'Vehículo', maximo: 60 },
  { nombre: 'placa', etiqueta: 'Placa', maximo: 12 },
];

const minutos = (segundos) => (segundos === null ? '—' : `${Math.max(1, Math.round(segundos / 60))} min`);

function FormularioRepartidor({ repartidor, cerrar, alGuardar }) {
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');

  const guardar = async (event) => {
    event.preventDefault();
    const datos = Object.fromEntries(new FormData(event.currentTarget));
    setOcupado(true);
    setError('');
    try {
      alGuardar(await guardarRepartidor({ ...datos, activo: repartidor?.activo ?? true }, repartidor?.id));
      cerrar();
    } catch (err) {
      setError(publicErrorMessage(err, 'No se pudo guardar el repartidor.'));
      setOcupado(false);
    }
  };

  return (
    <DialogoCatalogo titulo={repartidor ? 'Editar repartidor' : 'Nuevo repartidor'} ocupado={ocupado} error={error} cerrar={cerrar}>
      <form onSubmit={guardar}>
        <fieldset disabled={ocupado} className="admin-catalogo__formulario">
          {CAMPOS.map(({ nombre, etiqueta, maximo }) => (
            <label key={nombre}>{etiqueta}<input name={nombre} defaultValue={repartidor?.[nombre]} maxLength={maximo} required /></label>
          ))}
          <AccionesFormulario ocupado={ocupado} cerrar={cerrar} />
        </fieldset>
      </form>
    </DialogoCatalogo>
  );
}

// Empleados que reparten. Se desactivan en lugar de borrarse: así se conserva quién entregó cada pedido.
export default function AdminRepartidores() {
  const { panel, error, cargar, guardar } = useRepartos();
  const [editando, setEditando] = useState(null); // { repartidor? }
  const [ocupado, setOcupado] = useState(null);
  const [errorCambio, setErrorCambio] = useState('');

  const alternar = async ({ id, nombre, vehiculo, placa, activo }) => {
    setOcupado(id);
    setErrorCambio('');
    try {
      guardar(await guardarRepartidor({ nombre, vehiculo, placa, activo: !activo }, id));
    } catch (err) {
      setErrorCambio(publicErrorMessage(err, 'No se pudo cambiar el repartidor.'));
    } finally {
      setOcupado(null);
    }
  };

  const mensaje = errorCambio || error;
  return (
    <>
      {mensaje && <div className="admin-panel__notification admin-panel__notification--error" role="alert"><div className="admin-panel__notification-copy"><strong>{mensaje}</strong></div><button type="button" className="admin-catalogo__boton" onClick={() => { setErrorCambio(''); cargar(); }}>Reintentar</button></div>}
      {!panel && !error && <p role="status">Cargando repartidores…</p>}
      {panel && (
        <section className="admin-panel__section" aria-labelledby="repartidores-titulo">
          <div className="admin-panel__section-header">
            <div><h2 className="admin-panel__section-title" id="repartidores-titulo">Empleados que reparten</h2><p>Salen de la tienda, entregan y vuelven. Uno inactivo no aparece al armar un reparto.</p></div>
            <button type="button" className="admin-catalogo__boton admin-catalogo__boton--principal" onClick={() => setEditando({})}>Nuevo repartidor</button>
          </div>
          <div className="admin-panel__table-scroll" role="region" tabIndex={0} aria-label="Tabla de repartidores">
            <table className="admin-panel__table admin-catalogo__tabla">
              <thead><tr><th scope="col">Nombre</th><th scope="col">Vehículo</th><th scope="col">Estado</th><th scope="col">Entregas</th><th scope="col">Viajes</th><th scope="col">Promedio por viaje</th><th scope="col">Acciones</th></tr></thead>
              <tbody>
                {panel.repartidores.map((r) => (
                  <tr key={r.id}>
                    <th scope="row">{r.nombre}</th>
                    <td>{r.vehiculo}<br /><span className="admin-panel__date">{r.placa}</span></td>
                    <td><span className={`repartos-estado is-${r.activo || r.viaje ? r.estado : 'inactivo'}`}>{r.activo || r.viaje ? ESTADOS_REPARTIDOR[r.estado] : 'Inactivo'}</span></td>
                    <td>{r.entregas}</td><td>{r.viajes}</td><td>{minutos(r.segundos_promedio)}</td>
                    <td><div className="admin-catalogo__acciones">
                      <button type="button" className="admin-catalogo__boton" onClick={() => setEditando({ repartidor: r })}>Editar</button>
                      <button type="button" className={`admin-catalogo__boton ${r.activo ? 'admin-catalogo__boton--peligro' : ''}`} disabled={ocupado === r.id} onClick={() => alternar(r)}>{r.activo ? 'Desactivar' : 'Activar'}</button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {editando && <FormularioRepartidor repartidor={editando.repartidor} cerrar={() => setEditando(null)} alGuardar={guardar} />}
    </>
  );
}
