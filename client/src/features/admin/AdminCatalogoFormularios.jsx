import { useEffect, useRef, useState } from 'react';
import ProductImage from '../../shared/ui/ProductImage';

const TALLAS = ['XS', 'S', 'M', 'L', 'XL', 'UNICA'];
const STOCK_MAXIMO = 2147483647;

function imagenPermitida(valor) {
  if (!valor) return true;
  if (valor.startsWith('/') && !valor.startsWith('//') && !valor.includes('\\')) return true;
  try {
    const url = new URL(valor);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function ImagenCatalogo({ src, nombre }) {
  return (
    <div className="admin-catalogo__imagen">
      <ProductImage src={imagenPermitida(src) ? src : null} alt={nombre} />
    </div>
  );
}

export function DialogoCatalogo({ titulo, ocupado, error, cerrar, children }) {
  const dialogo = useRef(null);
  useEffect(() => {
    const elemento = dialogo.current;
    const anterior = document.activeElement;
    elemento.showModal();
    return () => {
      elemento.close();
      if (anterior?.isConnected) anterior.focus();
    };
  }, []);

  return (
    <dialog ref={dialogo} className="admin-catalogo__dialogo" aria-labelledby="catalogo-dialogo-titulo"
      onCancel={(event) => { event.preventDefault(); if (!ocupado) cerrar(); }}>
      <header className="admin-panel__section-header">
        <h2 className="admin-panel__section-title" id="catalogo-dialogo-titulo">{titulo}</h2>
        <button type="button" className="admin-catalogo__boton" onClick={cerrar} disabled={ocupado} aria-label="Cerrar formulario">Cerrar</button>
      </header>
      {error && <p role="alert" className="admin-catalogo__error-dialogo">{error}</p>}
      {children}
    </dialog>
  );
}

export function AccionesFormulario({ ocupado, cerrar }) {
  return (
    <div className="admin-catalogo__acciones">
      <button type="submit" className="admin-catalogo__boton admin-catalogo__boton--principal">
        {ocupado ? 'Guardando…' : 'Guardar'}
      </button>
      <button type="button" className="admin-catalogo__boton" onClick={cerrar}>Cancelar</button>
    </div>
  );
}

export function FormularioCategoria({ categoria, ocupado, cerrar, guardar }) {
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      const datos = new FormData(event.currentTarget);
      const nombre = datos.get('nombre').trim();
      const descripcion = datos.get('descripcion').trim();
      guardar(nombre ? { nombre, descripcion } : null, 'Escribe un nombre para la categoría.');
    }}>
      <fieldset disabled={ocupado} className="admin-catalogo__formulario">
        <label>Nombre<input name="nombre" defaultValue={categoria?.nombre} maxLength={80} required /></label>
        <label>Descripción<textarea name="descripcion" defaultValue={categoria?.descripcion} maxLength={1000} rows={3} /></label>
        <AccionesFormulario ocupado={ocupado} cerrar={cerrar} />
      </fieldset>
    </form>
  );
}

function CamposVariante({ prefijo = '', variante, incluyeStock, incluyeSku }) {
  return (
    <div className="admin-catalogo__columnas">
      <label>Talla
        <select name={prefijo + 'talla'} defaultValue={variante?.talla || ''} required>
          <option value="" disabled>Selecciona una talla</option>
          {TALLAS.map((talla) => <option key={talla} value={talla}>{talla === 'UNICA' ? 'Única' : talla}</option>)}
        </select>
      </label>
      <label>Color<input name={prefijo + 'color'} defaultValue={variante?.color} maxLength={50} required /></label>
      {incluyeSku && <label>SKU (opcional)<input name={prefijo + 'sku'} defaultValue={variante?.sku ?? ''} maxLength={80} /></label>}
      {incluyeStock && <label>Stock inicial<input name={prefijo + 'stock'} type="number" min="0" max={STOCK_MAXIMO} step="1" defaultValue="0" required /></label>}
    </div>
  );
}

function leerVariante(datos, prefijo = '', incluyeStock = false) {
  const talla = datos.get(prefijo + 'talla');
  const color = datos.get(prefijo + 'color').trim();
  if (!TALLAS.includes(talla) || !color) return null;
  const campos = { talla, color };
  if (datos.has(prefijo + 'sku')) campos.sku = datos.get(prefijo + 'sku').trim() || null;
  if (incluyeStock) {
    const texto = datos.get(prefijo + 'stock');
    const stock = Number(texto);
    if (!texto || !Number.isInteger(stock) || stock < 0 || stock > STOCK_MAXIMO) return null;
    campos.stock = stock;
  }
  return campos;
}

// Sin `producto` (alta desde Stock), el formulario pide a qué prenda pertenece.
export function FormularioVariante({ variante, producto, productos, ocupado, cerrar, guardar }) {
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      const datos = new FormData(event.currentTarget);
      const destino = producto ?? productos.find((p) => String(p.id) === datos.get('producto_id'));
      guardar(destino ? leerVariante(datos, '', !variante) : null, 'Revisa la prenda, la talla, el color y las existencias.', destino);
    }}>
      <fieldset className="admin-catalogo__formulario" disabled={ocupado}>
        {producto ? <p>Prenda: <strong>{producto.nombre}</strong></p> : (
          <label>Prenda
            <select name="producto_id" defaultValue="" required>
              <option value="" disabled>Selecciona una prenda</option>
              {productos.filter((p) => p.activo && !p.inventario_pendiente).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </label>
        )}
        <CamposVariante variante={variante} incluyeStock={!variante} incluyeSku />
        <AccionesFormulario ocupado={ocupado} cerrar={cerrar} />
      </fieldset>
    </form>
  );
}

export function FormularioProducto({ producto, categorias, ocupado, cerrar, guardar }) {
  const [imagen, setImagen] = useState(producto?.imagen_url ?? '');
  const [filas, setFilas] = useState([0]);
  const siguienteFila = useRef(1);

  function enviar(event) {
    event.preventDefault();
    const datos = new FormData(event.currentTarget);
    const nombre = datos.get('nombre').trim();
    const precio = datos.get('precio');
    const imagenUrl = imagen.trim();
    if (!nombre) return guardar(null, 'Escribe un nombre para el producto.');
    if (!/^\d+(?:\.\d{1,2})?$/.test(precio) || Number(precio) < 0.01 || Number(precio) > 99999999.99) {
      return guardar(null, 'Ingresa un precio entre 0,01 y 99 999 999,99 con un máximo de dos decimales.');
    }
    if (!imagenPermitida(imagenUrl)) return guardar(null, 'Usa una URL de imagen HTTP o HTTPS, o una ruta que comience con /.');

    const valores = {
      nombre, precio, categoria_id: Number(datos.get('categoria_id')),
      descripcion: datos.get('descripcion').trim(), imagen_url: imagenUrl || null,
      publico: datos.get('publico'),
    };
    if (!producto) {
      valores.variantes = filas.map((id) => leerVariante(datos, 'v' + id + '-', true));
      if (valores.variantes.includes(null)) return guardar(null, 'Revisa las tallas, colores y existencias iniciales.');
      const claves = new Set(valores.variantes.map(({ talla, color }) => talla + ':' + color.toLowerCase()));
      if (claves.size !== filas.length) return guardar(null, 'Cada combinación de talla y color debe ser única.');
    }
    guardar(valores);
  }

  return (
    <form onSubmit={enviar}>
      <fieldset className="admin-catalogo__formulario" disabled={ocupado}>
        <label>Nombre<input name="nombre" defaultValue={producto?.nombre} maxLength={120} required /></label>
        <div className="admin-catalogo__columnas">
          <label>Categoría
            <select name="categoria_id" defaultValue={producto?.categoria_id ?? ''} required>
              <option value="" disabled>Selecciona una categoría</option>
              {categorias.map((categoria) => <option key={categoria.id} value={categoria.id}>{categoria.nombre}</option>)}
            </select>
          </label>
          <label>Público
            <select name="publico" defaultValue={producto?.publico ?? 'unisex'} required>
              <option value="mujer">Mujer</option>
              <option value="hombre">Hombre</option>
              <option value="ninos">Niños</option>
              <option value="unisex">Unisex</option>
            </select>
          </label>
          <label>Precio (USD)<input name="precio" type="number" min="0.01" max="99999999.99" step="0.01" defaultValue={producto?.precio} required /></label>
        </div>
        <label>Descripción<textarea name="descripcion" defaultValue={producto?.descripcion} maxLength={1000} rows={3} /></label>
        <div className="admin-catalogo__vista-imagen">
          <label>URL de imagen
            <input name="imagen_url" value={imagen} onChange={(event) => setImagen(event.target.value)} maxLength={800} inputMode="url" placeholder="https://…" />
          </label>
          {imagen.trim() && <ImagenCatalogo src={imagen.trim()} nombre="Vista previa de la imagen" />}
        </div>
        {!producto && (
          <div className="admin-catalogo__variantes-iniciales">
            <h3>Variantes iniciales</h3>
            {filas.map((id, indice) => (
              <fieldset key={id} className="admin-catalogo__variante-inicial">
                <legend>Variante {indice + 1}</legend>
                <CamposVariante prefijo={'v' + id + '-'} incluyeStock />
                {filas.length > 1 && (
                  <button type="button" className="admin-catalogo__boton" onClick={() => setFilas(filas.filter((fila) => fila !== id))}>Quitar variante {indice + 1}</button>
                )}
              </fieldset>
            ))}
            <button type="button" className="admin-catalogo__boton" disabled={filas.length >= 100}
              onClick={() => { const id = siguienteFila.current++; setFilas([...filas, id]); }}>Añadir otra variante</button>
          </div>
        )}
        <AccionesFormulario ocupado={ocupado} cerrar={cerrar} />
      </fieldset>
    </form>
  );
}
