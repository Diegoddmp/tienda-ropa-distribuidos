import { useState } from 'react';
import { Link } from 'react-router-dom';
import { etiquetaPublico } from '../catalog/publicos';
import { ImagenCatalogo } from './AdminCatalogoFormularios';
import EdicionCatalogo from './EdicionCatalogo';
import { contiene } from './filtros';
import { useCatalogo } from './useCatalogo';

const MONEDA = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });

export default function AdminCatalogo() {
  const edicion = useCatalogo();
  const { catalogo, abrir } = edicion;
  const [buscar, setBuscar] = useState('');
  const [categoria, setCategoria] = useState('');
  const [eliminados, setEliminados] = useState(false);
  const productos = (catalogo?.productos ?? []).filter((p) => p.activo !== eliminados
    && (!categoria || String(p.categoria_id) === categoria) && contiene(buscar, p.nombre, p.categoria));

  return (
    <>
      <EdicionCatalogo edicion={edicion} />
      {catalogo && (
        <section className="admin-panel__section" aria-labelledby="catalogo-productos">
          <div className="admin-panel__section-header">
            <div>
              <h2 className="admin-panel__section-title" id="catalogo-productos">Prendas de la tienda</h2>
              <p>{catalogo.categorias.length === 0 ? 'Crea una categoría para poder registrar productos.' : `${productos.length} productos. Las tallas, colores y existencias están en Stock.`}</p>
            </div>
            <button className="admin-catalogo__boton admin-catalogo__boton--principal" disabled={!catalogo.categorias.length}
              onClick={() => abrir({ tipo: 'producto' })}>Nuevo producto</button>
          </div>
          <div className="admin-catalogo__formulario admin-panel__filtros" role="search">
            <label>Buscar<input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Nombre de la prenda" /></label>
            <label>Categoría
              <select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
                <option value="">Todas</option>
                {catalogo.categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
            <label>Estado
              <select value={eliminados ? 'eliminados' : 'activos'} onChange={(e) => setEliminados(e.target.value === 'eliminados')}>
                <option value="activos">En venta</option><option value="eliminados">Eliminados</option>
              </select>
            </label>
          </div>
          <div className="admin-panel__table-scroll" role="region" tabIndex={0} aria-label="Tabla de productos">
            <table className="admin-panel__table admin-catalogo__tabla">
              <thead><tr><th scope="col">Producto</th><th scope="col">Categoría</th><th scope="col">Precio</th><th scope="col">Acciones</th></tr></thead>
              <tbody>
                {productos.length === 0 && <tr><td colSpan={4}>Ningún producto coincide.</td></tr>}
                {productos.map((producto) => (
                  <tr key={producto.id}>
                    <th scope="row"><div className="admin-catalogo__producto">
                      <ImagenCatalogo src={producto.imagen_url} nombre={producto.nombre} />
                      {producto.nombre}
                    </div></th>
                    <td>{producto.categoria}{producto.publico ? ` · ${etiquetaPublico(producto.publico)}` : ''}</td>
                    <td className="admin-panel__money">{MONEDA.format(producto.precio)}</td>
                    <td><div className="admin-catalogo__acciones">
                      {producto.activo ? <>
                        <Link className="admin-catalogo__boton" to={`/admin/stock?producto=${producto.id}`}>Ver stock</Link>
                        <button className="admin-catalogo__boton" onClick={() => abrir({ tipo: 'producto', elemento: producto })}>Editar</button>
                        <button className="admin-catalogo__boton admin-catalogo__boton--peligro"
                          onClick={() => abrir({ tipo: 'producto', elemento: producto, eliminar: true })}>Eliminar</button>
                      </> : <span className="admin-panel__badge admin-panel__badge--cancelado">Eliminado</span>}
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
