import { useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import AjusteStock from './AjusteStock';
import EdicionCatalogo from './EdicionCatalogo';
import { contiene } from './filtros';
import { useCatalogo } from './useCatalogo';

// Niveles de stock: se usan en la etiqueta de cada fila y en el filtro.
const NIVELES = [
  { id: 'agotado', etiqueta: 'Agotado', clase: 'empty', incluye: (stock) => stock <= 0 },
  { id: 'bajo', etiqueta: 'Por terminarse', clase: 'low', incluye: (stock) => stock > 0 && stock < 5 },
  { id: 'disponible', etiqueta: 'Disponible', clase: 'available', incluye: (stock) => stock >= 5 },
];
const nivelDe = (stock) => NIVELES.find((nivel) => nivel.incluye(stock));

// Stock por talla y color: crear, editar, ajustar existencias y eliminar.
export default function AdminInventario() {
  const { inventario, errorInventario, obtenerInventario } = useOutletContext();
  const edicion = useCatalogo();
  const { catalogo, abrir } = edicion;
  const [parametros, setParametros] = useSearchParams();
  const productoId = parametros.get('producto') ?? '';
  const [buscar, setBuscar] = useState('');
  const [nivel, setNivel] = useState('');

  const productos = (catalogo?.productos ?? []).filter((p) => p.activo);
  const elegido = productos.find((p) => String(p.id) === productoId);
  const existencias = new Map(inventario.map((item) => [Number(item.variante_id), item.stock]));
  const filas = (elegido ? [elegido] : productos)
    .flatMap((producto) => producto.variantes.filter((v) => v.activo).map((variante) => ({ producto, variante, stock: existencias.get(Number(variante.id)) })))
    .filter(({ producto, variante, stock }) => contiene(buscar, producto.nombre, variante.talla, variante.color, variante.sku)
      && (!nivel || (stock !== undefined && nivelDe(stock).id === nivel)));

  return (
    <>
      <EdicionCatalogo edicion={edicion} />
      {errorInventario && <div className="admin-panel__notification admin-panel__notification--error" role="alert">{errorInventario}</div>}
      {catalogo && (
        <section className="admin-panel__section" aria-labelledby="admin-stock">
          <div className="admin-panel__section-header">
            <div><h2 id="admin-stock" className="admin-panel__section-title">{elegido ? elegido.nombre : 'Existencias por talla y color'}</h2><p>{filas.length} variantes. Los cambios se ven al instante en la tienda.</p></div>
            <button className="admin-catalogo__boton admin-catalogo__boton--principal" disabled={!productos.length}
              onClick={() => abrir({ tipo: 'variante', producto: elegido })}>Agregar stock</button>
          </div>
          <div className="admin-catalogo__formulario admin-panel__filtros" role="search">
            <label>Buscar<input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Prenda, talla o color" /></label>
            <label>Producto
              <select value={elegido ? productoId : ''} onChange={(e) => setParametros(e.target.value ? { producto: e.target.value } : {}, { replace: true })}>
                <option value="">Todos</option>
                {productos.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </label>
            <label>Nivel
              <select value={nivel} onChange={(e) => setNivel(e.target.value)}>
                <option value="">Todos</option>
                {NIVELES.map(({ id, etiqueta }) => <option key={id} value={id}>{etiqueta}</option>)}
              </select>
            </label>
          </div>
          <div className="admin-panel__table-scroll" role="region" aria-label="Tabla de stock; desplaza horizontalmente para ver todas las columnas" tabIndex={0}>
            <table className="admin-panel__table admin-panel__table--inventory">
              <thead><tr><th scope="col">Producto</th><th scope="col">Talla</th><th scope="col">Color</th><th scope="col">Stock</th><th scope="col">Actualizar</th><th scope="col">Acciones</th></tr></thead>
              <tbody>
                {filas.length === 0 && <tr><td colSpan={6} className="admin-panel__empty"><strong>No hay stock para mostrar</strong><span>Cambia los filtros o agrega stock.</span></td></tr>}
                {filas.map(({ producto, variante, stock }) => (
                  <tr key={variante.id}>
                    <td className="admin-panel__primary-cell">{producto.nombre}</td>
                    <td><span className="admin-panel__size">{variante.talla === 'UNICA' ? 'Única' : variante.talla}</span></td>
                    <td>{variante.color}</td>
                    <td>{stock === undefined
                      ? <span className="admin-panel__badge admin-panel__badge--pendiente">Sincronizando</span>
                      : <span className={`admin-panel__badge admin-panel__stock admin-panel__stock--${nivelDe(stock).clase}`}><strong>{stock}</strong><span>{nivelDe(stock).etiqueta}</span></span>}</td>
                    <td>{stock !== undefined && <AjusteStock varianteId={variante.id} stock={stock} alGuardar={obtenerInventario}
                      nombre={`${producto.nombre}, talla ${variante.talla}, color ${variante.color}`} />}</td>
                    <td><div className="admin-catalogo__acciones">
                      <button className="admin-catalogo__boton" onClick={() => abrir({ tipo: 'variante', producto, elemento: variante })}>Editar</button>
                      <button className="admin-catalogo__boton admin-catalogo__boton--peligro"
                        onClick={() => abrir({ tipo: 'variante', producto, elemento: variante, eliminar: true })}>Eliminar</button>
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
