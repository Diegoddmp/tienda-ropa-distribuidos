// Mapa de rutas de Sales: URL → middleware de seguridad → controlador.
// Aquí solo se declara QUÉ atiende cada ruta; la lógica vive en controllers/ y services/.
const express = require('express');
const { PERMISOS, soloInterno } = require('@tienda/shared');

function createRoutes({ auth, inventoryController, orderController, paymentController, noticeController, deliveryController, dispatchController }) {
    const { requerirAutenticacion, conPermiso } = auth;

    // /api/inventario (consulta pública, ajuste con permiso inventario:ajustar)
    const inventario = express.Router();
    inventario.get('/', inventoryController.listar);
    inventario.get('/producto/:id', inventoryController.listarPorProducto);
    inventario.patch('/variante/:id', ...conPermiso(PERMISOS.INVENTARIO_AJUSTAR), inventoryController.ajustar);

    // /api/pedidos
    const pedidos = express.Router();
    pedidos.get('/', requerirAutenticacion, orderController.listar);
    pedidos.get('/datos-entrega', requerirAutenticacion, deliveryController.datosParaPagar);
    pedidos.get('/conversaciones', ...conPermiso(PERMISOS.PEDIDOS_DESPACHAR), deliveryController.conversaciones);
    pedidos.get('/:id', requerirAutenticacion, orderController.obtener);
    pedidos.post('/', requerirAutenticacion, orderController.crearHeredado);
    pedidos.patch('/:id/estado', requerirAutenticacion, orderController.cambiarEstado);

    // Entrega y chat del pedido (dueño o administración)
    pedidos.get('/:id/entrega', requerirAutenticacion, deliveryController.obtener);
    pedidos.get('/:id/entrega/cotizacion', requerirAutenticacion, deliveryController.cotizar);
    pedidos.patch('/:id/entrega', requerirAutenticacion, deliveryController.cambiarDestino);
    pedidos.get('/:id/mensajes', requerirAutenticacion, deliveryController.mensajes);
    pedidos.post('/:id/mensajes', requerirAutenticacion, deliveryController.enviarMensaje);
    pedidos.patch('/:id/mensajes/leidos', requerirAutenticacion, deliveryController.marcarLeidos);

    // /api/pagos
    const pagos = express.Router();
    pagos.get('/tarjetas-prueba', paymentController.tarjetasPrueba);
    pagos.post('/checkout', requerirAutenticacion, paymentController.pagar);
    pagos.get('/', requerirAutenticacion, paymentController.listar);
    pagos.get('/:referencia', requerirAutenticacion, paymentController.obtener);

    // /api/avisos (cada usuario los suyos; la administración, también los de la tienda)
    const avisos = express.Router();
    avisos.get('/', requerirAutenticacion, noticeController.listar);
    avisos.patch('/leidos', requerirAutenticacion, noticeController.marcarLeidos);

    // /api/repartos (repartidores propios y sus viajes)
    const repartos = express.Router();
    repartos.use(...conPermiso(PERMISOS.PEDIDOS_DESPACHAR));
    repartos.get('/', dispatchController.panel);
    repartos.post('/', dispatchController.despachar);
    repartos.post('/repartidores', dispatchController.crearRepartidor);
    repartos.patch('/repartidores/:id', dispatchController.editarRepartidor);

    // /internal (solo otros servicios, con X-Internal-Token; no pasa por el Gateway)
    const internas = express.Router();
    internas.use(soloInterno);
    internas.get('/inventario', inventoryController.stockInterno);
    internas.post('/inventario', inventoryController.stockInicial);
    internas.post('/inventario/notificar', inventoryController.notificar);

    return { inventario, pedidos, pagos, avisos, repartos, internas };
}

module.exports = { createRoutes };
