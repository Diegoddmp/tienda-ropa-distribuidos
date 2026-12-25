import EdicionCatalogo from './EdicionCatalogo';
import { useCatalogo } from './useCatalogo';

export default function AdminCategorias() {
  const edicion = useCatalogo();
  const { catalogo, abrir } = edicion;

  return (
    <>
      <EdicionCatalogo edicion={edicion} />
      {catalogo && (
        <section className="admin-panel__section" aria-labelledby="catalogo-categorias">
          <div className="admin-panel__section-header">
            <div><h2 className="admin-panel__section-title" id="catalogo-categorias">Categorías de prendas</h2><p>Solo se puede eliminar una categoría sin productos.</p></div>
            <button className="admin-catalogo__boton admin-catalogo__boton--principal" onClick={() => abrir({ tipo: 'categoría' })}>Nueva categoría</button>
          </div>
          <div className="admin-panel__table-scroll" role="region" tabIndex={0} aria-label="Tabla de categorías">
            <table className="admin-panel__table admin-catalogo__tabla">
              <thead><tr><th scope="col">Nombre</th><th scope="col">Descripción</th><th scope="col">Productos</th><th scope="col">Acciones</th></tr></thead>
              <tbody>
                {catalogo.categorias.length === 0 && <tr><td colSpan={4}>Aún no hay categorías.</td></tr>}
                {catalogo.categorias.map((categoria) => (
                  <tr key={categoria.id}>
                    <th scope="row">{categoria.nombre}</th>
                    <td>{categoria.descripcion || '—'}</td>
                    <td>{catalogo.productos.filter((p) => p.categoria_id === categoria.id && p.activo).length}</td>
                    <td><div className="admin-catalogo__acciones">
                      <button className="admin-catalogo__boton" onClick={() => abrir({ tipo: 'categoría', elemento: categoria })}>Editar</button>
                      <button className="admin-catalogo__boton admin-catalogo__boton--peligro"
                        onClick={() => abrir({ tipo: 'categoría', elemento: categoria, eliminar: true })}>Eliminar</button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
