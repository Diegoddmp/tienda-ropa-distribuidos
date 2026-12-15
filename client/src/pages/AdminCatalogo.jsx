import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../services/api';
import { publicErrorMessage, readApiError } from '../services/apiError';
import {
  DialogoCatalogo, FormularioCategoria, FormularioProducto, FormularioVariante, ImagenCatalogo,
} from './AdminCatalogoFormularios';
import '../components/AdminPanel.css';
import './AdminCatalogo.css';

const INVENTARIO = '/admin#admin-panel-inventory-title';
const MONEDA = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });

function estadoRegistro(item) {
  if (!item.activo) return <span className="admin-panel__badge admin-panel__badge--cancelado">Desactivado</span>;
  if (item.inventario_pendiente) return <span className="admin-panel__badge admin-panel__badge--pendiente">Pendiente de inventario</span>;
  return <span className="admin-panel__badge admin-panel__stock--available">Activo</span>;
}

async function consultar(ruta, signal) {
  const respuesta = await apiFetch(ruta, { signal });
  if (!respuesta.ok) throw await readApiError(respuesta, 'No se pudo cargar el catálogo.');
  return respuesta.json();
}

function Tabla({ columnas, nombre, children }) {
  return (
    <div className="admin-panel__table-scroll" role="region" tabIndex={0} aria-label={nombre}>
      <table className="admin-panel__table admin-catalogo__tabla">
        <thead><tr>{columnas.map((columna) => <th key={columna} scope="col">{columna}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function TablaCategorias({ categorias, abrir }) {
  return (
    <section className="admin-panel__section" aria-labelledby="catalogo-categorias">
      <div className="admin-panel__section-header">
        <h2 className="admin-panel__section-title" id="catalogo-categorias">Categorías</h2>
        <button className="admin-catalogo__boton admin-catalogo__boton--principal" onClick={() => abrir({ tipo: 'categoría' })}>Nueva categoría</button>
      </div>
      <Tabla columnas={['Nombre', 'Descripción', 'Acciones']} nombre="Tabla de categorías">
        {categorias.length === 0 && <tr><td colSpan={3}>Aún no hay categorías.</td></tr>}
        {categorias.map((categoria) => (
          <tr key={categoria.id}>
            <th scope="row">{categoria.nombre}</th>
            <td>{categoria.descripcion || '—'}</td>
            <td><div className="admin-catalogo__acciones">
              <button className="admin-catalogo__boton" onClick={() => abrir({ tipo: 'categoría', elemento: categoria })}>Editar</button>
              <button className="admin-catalogo__boton admin-catalogo__boton--peligro"
                onClick={() => abrir({ tipo: 'categoría', elemento: categoria, eliminar: true })}>Eliminar</button>
            </div></td>
          </tr>
        ))}
      </Tabla>
    </section>
  );
}

function TablaProductos({ productos, categorias, productoId, seleccionar, abrir }) {
  return (
    <section className="admin-panel__section" aria-labelledby="catalogo-productos">
      <div className="admin-panel__section-header">
        <div>
          <h2 className="admin-panel__section-title" id="catalogo-productos">Productos</h2>
          {categorias.length === 0 && <p>Crea una categoría para poder registrar productos.</p>}
        </div>
        <button className="admin-catalogo__boton admin-catalogo__boton--principal" disabled={!categorias.length}
          onClick={() => abrir({ tipo: 'producto' })}>Nuevo producto</button>
      </div>
      <Tabla columnas={['Producto', 'Categoría', 'Precio', 'Estado', 'Acciones']} nombre="Tabla de productos">
        {productos.length === 0 && <tr><td colSpan={5}>Aún no hay productos.</td></tr>}
        {productos.map((producto) => (
          <tr key={producto.id}>
            <th scope="row"><div className="admin-catalogo__producto">
              <ImagenCatalogo src={producto.imagen_url} nombre={producto.nombre} />
              {producto.nombre}
            </div></th>
            <td>{producto.categoria}</td>
            <td className="admin-panel__money">{MONEDA.format(producto.precio)}</td>
            <td>{estadoRegistro(producto)}</td>
            <td><div className="admin-catalogo__acciones">
              <button className="admin-catalogo__boton" aria-expanded={productoId === producto.id}
                aria-controls="catalogo-variantes-panel" onClick={() => seleccionar(producto.id)}>
                {productoId === producto.id ? 'Ocultar variantes' : 'Variantes'}
              </button>
              {producto.activo && <>
                <button className="admin-catalogo__boton" onClick={() => abrir({ tipo: 'producto', elemento: producto })}>Editar</button>
                <button className="admin-catalogo__boton admin-catalogo__boton--peligro"
                  onClick={() => abrir({ tipo: 'producto', elemento: producto, eliminar: true })}>Desactivar</button>
              </>}
            </div></td>
          </tr>
        ))}
      </Tabla>
    </section>
  );
}

function TablaVariantes({ producto, abrir }) {
  return (
    <section className="admin-panel__section" id="catalogo-variantes-panel" aria-labelledby="catalogo-variantes">
      <div className="admin-panel__section-header">
        <div>
          <h2 className="admin-panel__section-title" id="catalogo-variantes">Variantes de {producto.nombre}</h2>
          <Link to={INVENTARIO}>Consultar o ajustar inventario</Link>
        </div>
        {producto.activo && !producto.inventario_pendiente && (
          <button className="admin-catalogo__boton admin-catalogo__boton--principal"
            onClick={() => abrir({ tipo: 'variante', producto })}>Nueva variante</button>
        )}
      </div>
      <Tabla columnas={['Talla', 'Color', 'SKU', 'Estado', 'Acciones']} nombre="Tabla de variantes">
        {producto.variantes.length === 0 && <tr><td colSpan={5}>Este producto aún no tiene variantes.</td></tr>}
        {producto.variantes.map((variante) => (
          <tr key={variante.id}>
            <td>{variante.talla === 'UNICA' ? 'Única' : variante.talla}</td>
            <th scope="row">{variante.color}</th>
            <td>{variante.sku || '—'}</td>
            <td>{estadoRegistro(variante)}</td>
            <td><div className="admin-catalogo__acciones">
              {producto.activo && variante.activo && <>
                <button className="admin-catalogo__boton" onClick={() => abrir({ tipo: 'variante', producto, elemento: variante })}>Editar</button>
                <button className="admin-catalogo__boton admin-catalogo__boton--peligro"
                  onClick={() => abrir({ tipo: 'variante', producto, elemento: variante, eliminar: true })}>Desactivar</button>
              </>}
            </div></td>
          </tr>
        ))}
      </Tabla>
    </section>
  );
}

function confirmarTexto({ tipo, elemento, producto }) {
  if (tipo === 'categoría') return 'Se eliminará «' + elemento.nombre + '» si no tiene productos asociados.';
  if (tipo === 'producto') return '«' + elemento.nombre + '» dejará de mostrarse en la tienda. Se conservará el historial.';
  return 'La variante ' + elemento.talla + ' · ' + elemento.color + ' de «' + producto.nombre + '» dejará de estar disponible. Se conservará el historial.';
}

export default function AdminCatalogo() {
  const [catalogo, setCatalogo] = useState(null);
  const [errorCarga, setErrorCarga] = useState('');
  const [revision, setRevision] = useState(0);
  const [productoId, setProductoId] = useState(null);
  const [dialogo, setDialogo] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [errorFormulario, setErrorFormulario] = useState('');
  const [aviso, setAviso] = useState('');
  const pendientes = catalogo?.productos.some((p) => p.activo && (
    p.inventario_pendiente || p.variantes.some((v) => v.activo && v.inventario_pendiente)
  ));

  const refrescar = () => setRevision((v) => v + 1);
  useEffect(() => {
    const control = new AbortController();
    Promise.all([
      consultar('/api/categorias', control.signal),
      consultar('/api/productos/administracion', control.signal),
    ]).then(([categorias, productos]) => {
      if (!control.signal.aborted) {
        setCatalogo({ categorias, productos });
        setErrorCarga('');
      }
    }).catch((error) => {
      if (!control.signal.aborted) setErrorCarga(publicErrorMessage(error, 'No se pudo cargar el catálogo. Intenta actualizar.'));
    });
    return () => control.abort();
  }, [revision]);

  useEffect(() => {
    if (!pendientes || errorCarga) return;
    const intervalo = setInterval(() => setRevision((v) => v + 1), 5000);
    return () => clearInterval(intervalo);
  }, [pendientes, errorCarga]);

  useEffect(() => {
    if (productoId) document.getElementById('catalogo-variantes-panel')?.scrollIntoView({ block: 'nearest' });
  }, [productoId]);

  const seleccionado = catalogo?.productos.find((p) => p.id === productoId);
  function abrir(operacion) {
    setErrorFormulario('');
    setAviso('');
    setDialogo(operacion);
  }

  async function guardar(datos, validacion) {
    if (!dialogo || ocupado) return;
    if (datos === null) {
      setErrorFormulario(validacion);
      return;
    }
    setOcupado(true);
    setErrorFormulario('');
    const { tipo, elemento, producto, eliminar } = dialogo;
    const base = tipo === 'categoría' ? '/api/categorias' :
      tipo === 'producto' ? '/api/productos' : '/api/productos/' + producto.id + '/variantes';
    const ruta = elemento ? base + '/' + elemento.id : base;
    const metodo = eliminar ? 'DELETE' : elemento ? 'PUT' : 'POST';

    try {
      const respuesta = await apiFetch(ruta, { method: metodo, body: datos });
      if (!respuesta.ok) throw await readApiError(respuesta, 'No se pudo guardar el cambio.');
      const sujeto = tipo[0].toUpperCase() + tipo.slice(1);
      const terminacion = tipo === 'producto' ? 'o' : 'a';
      const resultado = eliminar ? (tipo === 'categoría' ? 'eliminada' : 'desactivad' + terminacion)
        : elemento ? 'actualizad' + terminacion : 'cread' + terminacion;
      setAviso(sujeto + ' ' + resultado + (respuesta.status === 202 ? '. El stock se está sincronizando.' : ' correctamente.'));
      setDialogo(null);
      refrescar();
    } catch (error) {
      setErrorFormulario(publicErrorMessage(error, 'No se pudo completar la operación. Revisa la conexión y actualiza el listado.'));
    } finally {
      setOcupado(false);
    }
  }

  const cerrar = () => setDialogo(null);
  const accion = dialogo?.eliminar ? (dialogo.tipo === 'categoría' ? 'Eliminar' : 'Desactivar') : dialogo?.elemento ? 'Editar' : 'Crear';
  const Formulario = dialogo?.tipo === 'categoría' ? FormularioCategoria :
    dialogo?.tipo === 'producto' ? FormularioProducto : FormularioVariante;

  return (
    <div className="admin-panel admin-catalogo">
      <header className="admin-panel__header">
        <div>
          <p className="admin-panel__eyebrow"><Link to="/">← LUNARIA</Link> / ADMINISTRACIÓN</p>
          <h1 className="admin-panel__title">Categorías y productos</h1>
          <nav className="admin-panel__tabs" aria-label="Secciones de administración">
            <Link to="/admin">Pedidos e inventario</Link>
            <Link to="/admin/catalogo" aria-current="page">Categorías y productos</Link>
            <Link to="/admin/observabilidad">Observabilidad</Link>
          </nav>
        </div>
        <button className="admin-catalogo__boton" onClick={refrescar}>Actualizar listado</button>
      </header>

      {aviso && <div className="admin-panel__notification" role="status">{aviso}</div>}
      {errorCarga && <div className="admin-panel__notification admin-panel__notification--error" role="alert">{errorCarga}</div>}
      {!catalogo && !errorCarga && <p role="status">Cargando catálogo…</p>}
      {catalogo && <>
        <TablaCategorias categorias={catalogo.categorias} abrir={abrir} />
        <TablaProductos {...catalogo} abrir={abrir} productoId={productoId} seleccionar={(id) => setProductoId(productoId === id ? null : id)} />
        {seleccionado && <TablaVariantes producto={seleccionado} abrir={abrir} />}
      </>}

      {dialogo && (
        <DialogoCatalogo titulo={accion + ' ' + dialogo.tipo} ocupado={ocupado} error={errorFormulario} cerrar={cerrar}>
          {dialogo.eliminar ? (
            <div className="admin-catalogo__formulario">
              <p>{confirmarTexto(dialogo)}</p>
              <div className="admin-catalogo__acciones">
                <button className="admin-catalogo__boton" onClick={cerrar} disabled={ocupado}>Cancelar</button>
                <button className="admin-catalogo__boton admin-catalogo__boton--peligro" onClick={() => guardar()} disabled={ocupado}>
                  {ocupado ? 'Guardando…' : 'Confirmar'}
                </button>
              </div>
            </div>
          ) : (
            <Formulario categoria={dialogo.elemento} producto={dialogo.elemento} variante={dialogo.elemento}
              categorias={catalogo.categorias} ocupado={ocupado} cerrar={cerrar} guardar={guardar} />
          )}
        </DialogoCatalogo>
      )}
    </div>
  );
}
