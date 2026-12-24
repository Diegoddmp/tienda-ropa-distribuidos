// Mapa de rutas de Sales: URL → middleware de seguridad → controlador.
// Aquí solo se declara QUÉ atiende cada ruta; la lógica vive en controllers/ y services/.
const express = require('express');
const { soloInterno } = require('@tienda/shared');

function createRoutes({ auth, inventoryController, orderController, paymentController }) {
    const { requerirAutenticacion, soloAdministrador } = auth;

    // /api/inventario (consulta pública, ajuste solo administrador)
    const inventario = express.Router();
    inventario.get('/', inventoryController.listar);
    inventario.get('/producto/:id', inventoryController.listarPorProducto);
    inventario.patch('/variante/:id', ...soloAdministrador, inventoryController.ajustar);

    // /api/pedidos
    const pedidos = express.Router();
    pedidos.get('/', requerirAutenticacion, orderController.listar);
    pedidos.get('/:id', requerirAutenticacion, orderController.obtener);
    pedidos.post('/', requerirAutenticacion, orderController.crearHeredado);
    pedidos.patch('/:id/estado', requerirAutenticacion, orderController.cambiarEstado);

    // /api/pagos
    const pagos = express.Router();
    pagos.get('/tarjetas-prueba', paymentController.tarjetasPrueba);
    pagos.post('/checkout', requerirAutenticacion, paymentController.pagar);
    pagos.get('/', requerirAutenticacion, paymentController.listar);
    pagos.get('/:referencia', requerirAutenticacion, paymentController.obtener);

    // /internal (solo otros servicios, con X-Internal-Token; no pasa por el Gateway)
    const internas = express.Router();
    internas.use(soloInterno);
    internas.get('/inventario', inventoryController.stockInterno);
    internas.post('/inventario', inventoryController.stockInicial);
    internas.post('/inventario/notificar', inventoryController.notificar);

    return { inventario, pedidos, pagos, internas };
}

module.exports = { createRoutes };
