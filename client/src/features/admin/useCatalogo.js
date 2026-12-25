// Datos del catálogo y operaciones de crear, editar y eliminar. Lo comparten Productos, Categorías y Stock.
import { useEffect, useState } from 'react';
import { guardarElementoCatalogo, listarCategorias, listarProductosAdministracion } from './adminCatalogoApi';
import { publicErrorMessage, readApiError } from '../../shared/api/apiError';

async function consultar(peticion) {
  const respuesta = await peticion;
  if (!respuesta.ok) throw await readApiError(respuesta, 'No se pudo cargar el catálogo.');
  return respuesta.json();
}

export function useCatalogo() {
  const [catalogo, setCatalogo] = useState(null);
  const [errorCarga, setErrorCarga] = useState('');
  const [revision, setRevision] = useState(0);
  const [dialogo, setDialogo] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [errorFormulario, setErrorFormulario] = useState('');
  const [aviso, setAviso] = useState('');
  const pendientes = catalogo?.productos.some((p) => p.activo && (
    p.inventario_pendiente || p.variantes.some((v) => v.activo && v.inventario_pendiente)
  ));

  useEffect(() => {
    const control = new AbortController();
    Promise.all([
      consultar(listarCategorias(control.signal)),
      consultar(listarProductosAdministracion(control.signal)),
    ]).then(([categorias, productos]) => {
      if (control.signal.aborted) return;
      setCatalogo({ categorias, productos });
      setErrorCarga('');
    }).catch((error) => {
      if (!control.signal.aborted) setErrorCarga(publicErrorMessage(error, 'No se pudo cargar el catálogo. Recarga la página.'));
    });
    return () => control.abort();
  }, [revision]);

  useEffect(() => {
    if (!pendientes || errorCarga) return undefined;
    const intervalo = setInterval(() => setRevision((v) => v + 1), 5000);
    return () => clearInterval(intervalo);
  }, [pendientes, errorCarga]);

  const abrir = (operacion) => {
    setErrorFormulario('');
    setAviso('');
    setDialogo(operacion);
  };
  const cerrar = () => setDialogo(null);

  // datos null = el formulario no es válido; `producto` llega cuando se elige dentro del formulario.
  async function guardar(datos, validacion, producto = dialogo?.producto) {
    if (!dialogo || ocupado) return;
    if (datos === null) {
      setErrorFormulario(validacion);
      return;
    }
    setOcupado(true);
    setErrorFormulario('');
    const { tipo, elemento, eliminar } = dialogo;
    try {
      const respuesta = await guardarElementoCatalogo({ ...dialogo, producto }, datos);
      if (!respuesta.ok) throw await readApiError(respuesta, 'No se pudo guardar el cambio.');
      const accion = eliminar ? 'eliminad' : elemento ? 'actualizad' : 'cread';
      setAviso(tipo[0].toUpperCase() + tipo.slice(1) + ' ' + accion + (tipo === 'producto' ? 'o' : 'a')
        + (respuesta.status === 202 ? '. El stock se está sincronizando.' : ' correctamente.'));
      cerrar();
      setRevision((v) => v + 1);
    } catch (error) {
      setErrorFormulario(publicErrorMessage(error, 'No se pudo completar la operación. Revisa la conexión.'));
    } finally {
      setOcupado(false);
    }
  }

  return { catalogo, errorCarga, aviso, dialogo, ocupado, errorFormulario, abrir, cerrar, guardar };
}
