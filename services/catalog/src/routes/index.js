// Mapa de rutas de Catalog: URL → middleware de seguridad → controlador.
// Aquí solo se declara QUÉ atiende cada ruta; la lógica vive en controllers/ y services/.
const express = require('express');
const { AppError, idEnteroValido, soloInterno } = require('@tienda/shared');

// Valida un parámetro de ruta antes del middleware de seguridad y del controlador.
function validarParametro(mensaje) {
    return (_req, _res, next, id) => {
        if (!idEnteroValido(id)) throw new AppError(400, mensaje);
        next();
    };
}

function createRoutes({ auth, productController, variantController, categoryController, internalController }) {
    const { soloAdministrador } = auth;

    // /api/productos (consulta pública, administración solo administrador)
    const productos = express.Router();
    productos.get('/', productController.listar);
    productos.get('/administracion', ...soloAdministrador, productController.listarAdministracion);
    productos.get('/:id', productController.obtener);
    productos.post('/', ...soloAdministrador, productController.crear);
    productos.put('/:id', ...soloAdministrador, productController.actualizar);
    productos.delete('/:id', ...soloAdministrador, productController.desactivar);

    // /api/productos/:productoId/variantes
    const variantes = express.Router({ mergeParams: true });
    variantes.use((req, _res, next) => {
        if (!idEnteroValido(req.params.productoId)) throw new AppError(400, 'ID de producto inválido');
        next();
    });
    variantes.param('id', validarParametro('ID de variante inválido'));
    variantes.get(['/', '/:id'], variantController.listar);
    variantes.post('/', ...soloAdministrador, variantController.crear);
    variantes.put('/:id', ...soloAdministrador, variantController.actualizar);
    variantes.delete('/:id', ...soloAdministrador, variantController.desactivar);

    // /api/categorias
    const categorias = express.Router();
    categorias.param('id', validarParametro('ID de categoría inválido'));
    categorias.get('/', categoryController.listar);
    categorias.get('/:id', categoryController.obtener);
    categorias.post('/', ...soloAdministrador, categoryController.crear);
    categorias.put('/:id', ...soloAdministrador, categoryController.actualizar);
    categorias.delete('/:id', ...soloAdministrador, categoryController.eliminar);

    // /internal (solo otros servicios, con X-Internal-Token; no pasa por el Gateway)
    const internas = express.Router();
    internas.use(soloInterno);
    internas.get('/variantes', internalController.variantes);

    return { productos, variantes, categorias, internas };
}

module.exports = { createRoutes };
