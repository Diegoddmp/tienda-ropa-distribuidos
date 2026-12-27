// lazy() que sobrevive a una versión nueva de la tienda.
// Cada compilación cambia el nombre de los archivos (EntregaEnVivo-abc123.js). Una pestaña abierta
// antes de publicar pide el nombre viejo, el servidor responde 404 y la página quedaría en blanco.
// Si eso pasa, se recarga UNA vez para traer la versión nueva (la marca evita recargar sin fin).
import { lazy } from 'react';

const MARCA = 'tienda.recargaPorVersion';

export const esArchivoViejo = (error) => /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Failed to fetch/i
  .test(String(error?.message ?? error));

export function cargaDiferida(importar) {
  return lazy(async () => {
    try {
      const modulo = await importar();
      sessionStorage.removeItem(MARCA);
      return modulo;
    } catch (error) {
      if (esArchivoViejo(error) && !sessionStorage.getItem(MARCA)) {
        sessionStorage.setItem(MARCA, '1');
        window.location.reload();
        return new Promise(() => {}); // Nada que mostrar: la página se está recargando.
      }
      throw error;
    }
  });
}
