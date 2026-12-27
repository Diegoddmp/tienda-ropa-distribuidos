// Mapa de rutas de Sales: URL → middleware de seguridad → controlador.
// Aquí solo se declara QUÉ atiende cada ruta; la lógica vive en controllers/ y services/.
const express = require('express');
const { PERMISOS, soloInterno } = require('@tienda/shared');

function createRoutes({ auth, inventoryController, orderController, paymentController, noticeController, deliveryController, dispatchController, chatController }) {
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
    pedidos.get('/estimado', requerirAutenticacion, deliveryController.estimar);
    pedidos.get('/:id', requerirAutenticacion, orderController.obtener);
    pedidos.post('/', requerirAutenticacion, orderController.crearHeredado);
    pedidos.patch('/:id/estado', requerirAutenticacion, orderController.cambiarEstado);

    // Entrega del pedido (dueño o administración)
    pedidos.get('/:id/entrega', requerirAutenticacion, deliveryController.obtener);
    pedidos.get('/:id/entrega/cotizacion', requerirAutenticacion, deliveryController.cotizar);
    pedidos.patch('/:id/entrega', requerirAutenticacion, deliveryController.cambiarDestino);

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

    // /api/mensajes: una conversación por cliente con la tienda, a cualquier hora.
    // Sin :cliente = la propia; con :cliente = la tienda responde a ese cliente.
    const mensajes = express.Router();
    mensajes.use(requerirAutenticacion);
    const tienda = conPermiso(PERMISOS.PEDIDOS_DESPACHAR);
    mensajes.get('/', chatController.mensajes);
    mensajes.post('/', chatController.enviar);
    mensajes.patch('/leidos', chatController.marcarLeidos);
    mensajes.get('/conversaciones', ...tienda, chatController.conversaciones);
    mensajes.get('/clientes/:cliente', ...tienda, chatController.mensajes);
    mensajes.post('/clientes/:cliente', ...tienda, chatController.enviar);
    mensajes.patch('/clientes/:cliente/leidos', ...tienda, chatController.marcarLeidos);

    // /api/repartos (repartidores propios y sus viajes)
    const repartos = express.Router();
    repartos.use(...conPermiso(PERMISOS.PEDIDOS_DESPACHAR));
    repartos.get('/', dispatchController.panel);
    repartos.get('/plan', dispatchController.plan);
    repartos.post('/', dispatchController.despachar);
    repartos.post('/repartidores', dispatchController.crearRepartidor);
    repartos.patch('/repartidores/:id', dispatchController.editarRepartidor);

    // /internal (solo otros servicios, con X-Internal-Token; no pasa por el Gateway)
    const internas = express.Router();
    internas.use(soloInterno);
    internas.get('/inventario', inventoryController.stockInterno);
    internas.post('/inventario', inventoryController.stockInicial);
    internas.post('/inventario/notificar', inventoryController.notificar);

    return { inventario, pedidos, pagos, avisos, mensajes, repartos, internas };
}

module.exports = { createRoutes };
