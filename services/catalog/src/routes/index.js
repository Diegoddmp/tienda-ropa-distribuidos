// Mapa de rutas de Catalog: URL → middleware de seguridad → controlador.
// Aquí solo se declara QUÉ atiende cada ruta; la lógica vive en controllers/ y services/.
const express = require('express');
const { AppError, PERMISOS, idEnteroValido, soloInterno } = require('@tienda/shared');

// Valida un parámetro de ruta antes del middleware de seguridad y del controlador.
function validarParametro(mensaje) {
    return (_req, _res, next, id) => {
        if (!idEnteroValido(id)) throw new AppError(400, mensaje);
        next();
    };
}

function createRoutes({ auth, productController, variantController, categoryController, internalController }) {
    const gestionar = auth.conPermiso(PERMISOS.CATALOGO_GESTIONAR);

    // /api/productos (consulta pública, administración con permiso catalogo:gestionar)
    const productos = express.Router();
    productos.get('/', productController.listar);
    productos.get('/administracion', ...gestionar, productController.listarAdministracion);
    productos.get('/:id', productController.obtener);
    productos.post('/', ...gestionar, productController.crear);
    productos.put('/:id', ...gestionar, productController.actualizar);
    productos.delete('/:id', ...gestionar, productController.desactivar);

    // /api/productos/:productoId/variantes
    const variantes = express.Router({ mergeParams: true });
    variantes.use((req, _res, next) => {
        if (!idEnteroValido(req.params.productoId)) throw new AppError(400, 'ID de producto inválido');
        next();
    });
    variantes.param('id', validarParametro('ID de variante inválido'));
    variantes.get(['/', '/:id'], variantController.listar);
    variantes.post('/', ...gestionar, variantController.crear);
    variantes.put('/:id', ...gestionar, variantController.actualizar);
    variantes.delete('/:id', ...gestionar, variantController.desactivar);

    // /api/categorias
    const categorias = express.Router();
    categorias.param('id', validarParametro('ID de categoría inválido'));
    categorias.get('/', categoryController.listar);
    categorias.get('/:id', categoryController.obtener);
    categorias.post('/', ...gestionar, categoryController.crear);
    categorias.put('/:id', ...gestionar, categoryController.actualizar);
    categorias.delete('/:id', ...gestionar, categoryController.eliminar);

    // /internal (solo otros servicios, con X-Internal-Token; no pasa por el Gateway)
    const internas = express.Router();
    internas.use(soloInterno);
    internas.get('/variantes', internalController.variantes);

    return { productos, variantes, categorias, internas };
}

module.exports = { createRoutes };
