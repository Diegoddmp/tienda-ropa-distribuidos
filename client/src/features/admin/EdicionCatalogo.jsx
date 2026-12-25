// Avisos y ventana emergente de crear, editar o eliminar, iguales en Productos, Categorías y Stock.
import { DialogoCatalogo, FormularioCategoria, FormularioProducto, FormularioVariante } from './AdminCatalogoFormularios';

const FORMULARIOS = { categoría: FormularioCategoria, producto: FormularioProducto, variante: FormularioVariante };

function confirmarTexto({ tipo, elemento, producto }) {
  if (tipo === 'categoría') return 'Se eliminará «' + elemento.nombre + '» si no tiene productos asociados.';
  if (tipo === 'producto') return '«' + elemento.nombre + '» dejará de mostrarse en la tienda. Se conserva el historial de ventas.';
  return 'La variante ' + elemento.talla + ' · ' + elemento.color + ' de «' + producto.nombre + '» dejará de venderse. Se conserva el historial de ventas.';
}

export default function EdicionCatalogo({ edicion }) {
  const { catalogo, errorCarga, aviso, dialogo, ocupado, errorFormulario, cerrar, guardar } = edicion;
  const Formulario = FORMULARIOS[dialogo?.tipo];
  const accion = dialogo?.eliminar ? 'Eliminar' : dialogo?.elemento ? 'Editar' : 'Crear';

  return (
    <>
      {aviso && <div className="admin-panel__notification" role="status">{aviso}</div>}
      {errorCarga && <div className="admin-panel__notification admin-panel__notification--error" role="alert">{errorCarga}</div>}
      {!catalogo && !errorCarga && <p role="status">Cargando…</p>}
      {dialogo && catalogo && (
        <DialogoCatalogo titulo={accion + ' ' + dialogo.tipo} ocupado={ocupado} error={errorFormulario} cerrar={cerrar}>
          {dialogo.eliminar ? (
            <div className="admin-catalogo__formulario">
              <p>{confirmarTexto(dialogo)}</p>
              <div className="admin-catalogo__acciones">
                <button className="admin-catalogo__boton" onClick={cerrar} disabled={ocupado}>Cancelar</button>
                <button className="admin-catalogo__boton admin-catalogo__boton--peligro" onClick={() => guardar()} disabled={ocupado}>
                  {ocupado ? 'Eliminando…' : 'Eliminar'}
                </button>
              </div>
            </div>
          ) : (
            <Formulario categoria={dialogo.elemento} producto={dialogo.tipo === 'variante' ? dialogo.producto : dialogo.elemento} variante={dialogo.elemento}
              categorias={catalogo.categorias} productos={catalogo.productos} ocupado={ocupado} cerrar={cerrar} guardar={guardar} />
          )}
        </DialogoCatalogo>
      )}
    </>
  );
}
