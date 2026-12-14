// NUEVO: servidor de integración aislado. Ejecuta las rutas reales con un pool en memoria.
// No conecta a PostgreSQL ni modifica datos del proyecto.
async function createMemoryServer(port = 0, { useSales = false } = {}) {
  const state = { stock: 8, orders: [], details: [], movements: [], history: [], payments: [], log: [], releases: [], failCommit: false, failRollback: false };
  const variant = () => ({ id: 1, variante_id: 1, producto_id: 1, nombre: 'Prenda de integración', producto: 'Prenda de integración', talla: 'M', color: 'Negro', precio: '15.00', stock: state.stock });
  const product = () => ({ id: 1, nombre: variant().nombre, descripcion: 'Producto exclusivo del servidor de pruebas en memoria.', precio: '15.00', categoria: 'Camisetas', imagen_url: null, variantes: [{ id: 1, talla: 'M', color: 'Negro', stock: state.stock }] });
  const rows = (items) => ({ rows: items, rowCount: items.length });

  async function query(sql, params = []) {
    const text = (typeof sql === 'string' ? sql : sql.text).replace(/\s+/g, ' ').trim();
    state.log.push(text.split(' ').slice(0, 3).join(' '));
    if (text === 'SELECT NOW()') return rows([{ now: new Date() }]);
    // ---- Sales con base propia: el stock vive en la tabla inventario ----
    const inv = () => ({ variante_id: 1, producto_id: 1, stock: state.stock });
    if (text.includes('FROM inventario') && text.includes('ANY(')) return rows(params[0].includes(1) ? [inv()] : []);
    if (text.includes('FROM inventario WHERE variante_id = $1')) return rows(Number(params[0]) === 1 ? [inv()] : []);
    if (text.includes('FROM inventario WHERE producto_id = $1')) return rows(Number(params[0]) === 1 ? [inv()] : []);
    if (text.startsWith('SELECT variante_id, stock FROM inventario')) return rows([inv()]);
    if (text.startsWith('UPDATE inventario')) { state.stock = params[0]; return rows([{ id: 1, producto_id: 1, stock: state.stock }]); }
    if (text.startsWith('INSERT INTO inventario')) { if (Number(params[0]) === 1) state.stock = params.at(-1); return rows([{ variante_id: params[0] }]); }
    // ---- Pagos simulados ----
    if (text.startsWith("SELECT COALESCE(pg.estado, 'sin_pago')")) return rows([{ estado_pago: state.payments.find((p) => p.pedido_id === Number(params[0]))?.estado || 'sin_pago' }]);
    if (text.startsWith('INSERT INTO pagos')) {
      const [referencia, usuario_id, clave, monto, marca, ultimos4] = params;
      if (state.payments.some((p) => p.usuario_id === String(usuario_id) && p.clave_idempotencia === clave)) return rows([]);
      const rechazado = text.includes("'rechazado'");
      const pago = { id: state.payments.length + 1, referencia, pedido_id: null, usuario_id: String(usuario_id), clave_idempotencia: clave, monto, moneda: 'USD', metodo: 'tarjeta_simulada', marca, ultimos4, estado: rechazado ? 'rechazado' : 'pendiente', motivo: rechazado ? params[6] : null, creado_en: new Date().toISOString(), actualizado_en: new Date().toISOString() };
      state.payments.push(pago); return rows([pago]);
    }
    if (text.startsWith('UPDATE pagos') && text.includes("SET estado = 'aprobado'")) {
      const pago = state.payments.find((p) => p.id === params[2]);
      Object.assign(pago, { estado: 'aprobado', pedido_id: params[0], motivo: params[1] }); return rows([pago]);
    }
    if (text.startsWith('UPDATE pagos') && text.includes("SET estado = 'reembolsado'")) {
      const hechos = state.payments.filter((p) => p.pedido_id === Number(params[0]) && p.estado === 'aprobado');
      hechos.forEach((p) => { p.estado = 'reembolsado'; }); return rows(hechos.map(({ referencia, estado }) => ({ referencia, estado })));
    }
    if (text.startsWith('SELECT * FROM pagos WHERE usuario_id = $1 AND clave_idempotencia = $2')) return rows(state.payments.filter((p) => p.usuario_id === String(params[0]) && p.clave_idempotencia === params[1]));
    if (text.startsWith('SELECT * FROM pagos WHERE referencia = $1')) return rows(state.payments.filter((p) => p.referencia === params[0]));
    if (text.startsWith('SELECT * FROM pagos')) return rows([...state.payments].reverse().filter((p) => !params.length || p.usuario_id === String(params[0])));
    if (text.includes('FROM variantes_producto') && text.includes('ANY(')) return rows(params[0].includes(1) ? [variant()] : []);
    if (text.includes('FROM variantes_producto') && text.startsWith('SELECT')) {
      if (text.includes('WHERE id = $1') && Number(params[0]) !== 1) return rows([]);
      return rows([variant()]);
    }
    if (text.startsWith('UPDATE variantes_producto')) { state.stock = params[0]; return rows([variant()]); }
    if (text.startsWith('INSERT INTO movimientos_inventario')) { state.movements.push(params); return rows([]); }
    if (text.startsWith('INSERT INTO pedidos')) {
      const order = { id: state.orders.length + 1, usuario_id: params[2] === undefined ? null : String(params[2]), nombre_cliente: params[0], total: params[1], estado: 'pendiente', fecha_pedido: new Date().toISOString() };
      state.orders.push(order); return rows([order]);
    }
    if (text.startsWith('INSERT INTO detalle_pedido')) {
      const item = { id: state.details.length + 1, pedido_id: params[0], variante_id: params[1], cantidad: params[2], precio_unitario: params[3], nombre_producto: params[4], talla: params[5], color: params[6] };
      state.details.push(item); return rows([item]);
    }
    if (text.startsWith('SELECT') && text.includes('FROM detalle_pedido')) return rows(state.details.filter((item) => item.pedido_id === Number(params[0])));
    if (text.startsWith('INSERT INTO historial_estado_pedido')) { state.history.push(params); return rows([]); }
    if (text.startsWith('SELECT') && text.includes('FROM pedidos') && /WHERE (p\.)?usuario_id/.test(text)) return rows([...state.orders].reverse().filter((order) => order.usuario_id === String(params[0])));
    if (text.startsWith('SELECT') && text.includes('FROM pedidos')) return rows(params.length ? state.orders.filter((order) => order.id === Number(params[0])) : [...state.orders].reverse());
    if (text.startsWith('UPDATE pedidos')) {
      const order = state.orders.find((item) => item.id === Number(params[1]));
      if (!order) return rows([]);
      order.estado = params[0]; return rows([order]);
    }
    throw new Error(`Consulta no contemplada en el servidor de pruebas: ${text}`);
  }

  const pool = {
    query,
    async connect() {
      let snapshot;
      return {
        async query(sql, params) {
          if (sql === 'BEGIN') { snapshot = structuredClone({ stock: state.stock, orders: state.orders, details: state.details, movements: state.movements, history: state.history, payments: state.payments }); state.log.push('BEGIN'); return rows([]); }
          if (sql === 'COMMIT') { if (state.failCommit) throw new Error('Fallo de COMMIT simulado'); state.log.push('COMMIT'); return rows([]); }
          if (sql === 'ROLLBACK') {
            state.log.push('ROLLBACK');
            if (state.failRollback) throw new Error('Fallo de ROLLBACK simulado');
            if (snapshot) Object.assign(state, snapshot);
            return rows([]);
          }
          return query(sql, params);
        },
        release(error) { state.releases.push(error); },
      };
    },
  };

  // Inyecta la dependencia antes de cargar las rutas; no requiere cambios en su código.
  const root = useSales ? '../../../services/sales' : '../..';
  const dbPath = require.resolve(root + '/config/db');
  const inventoryPath = require.resolve(root + '/routes/inventario.routes');
  const ordersPath = require.resolve(root + '/routes/pedidos.routes');
  const modules = [dbPath, inventoryPath, ordersPath];
  // Sales consulta precios y nombres a Catalog por HTTP: aquí se sustituye por datos fijos.
  const catalogStub = {
    obtenerVariantes: async (ids) => new Map(ids.map(Number).filter((id) => id === 1).map((id) => [id, variant()])),
    urlCatalogo: () => 'http://catalogo-en-memoria'
  };
  if (useSales) {
    const catalogPath = require.resolve(root + '/lib/catalogo');
    modules.push(catalogPath, require.resolve(root + '/routes/pagos.routes'), require.resolve(root + '/routes/internal.routes'));
  }
  const previousModules = modules.map(path => require.cache[path]);
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { pool } };
  if (useSales) {
    const catalogPath = require.resolve(root + '/lib/catalogo');
    require.cache[catalogPath] = { id: catalogPath, filename: catalogPath, loaded: true, exports: catalogStub };
  }
  modules.slice(1).forEach((path) => { if (!path.endsWith('catalogo.js')) delete require.cache[path]; });

  let server;
  let io;
  try {
    if (useSales) {
      ({ server, io } = require(root + '/server').createSalesServer());
    } else {
      const http = require('node:http');
      const express = require('express');
      const cors = require('cors');
      const { Server } = require('socket.io');
      const app = express();
      app.use(cors()); app.use(express.json());
      server = http.createServer(app);
      io = new Server(server, { cors: { origin: '*' } });
      app.set('io', io);
      app.use('/api/inventario', require(inventoryPath));
      app.use('/api/pedidos', require(ordersPath));
      app.get('/api/productos', (_req, res) => res.json([product()]));
      app.get('/api/productos/:id', (req, res) => Number(req.params.id) === 1 ? res.json(product()) : res.sendStatus(404));
    }
  } finally {
    modules.forEach((path, index) => {
      if (previousModules[index]) require.cache[path] = previousModules[index];
      else delete require.cache[path];
    });
  }
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { state, io, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => io.close(resolve)) };
}

module.exports = { createMemoryServer };

if (require.main === module && process.argv.includes('--serve')) {
  createMemoryServer(Number(process.env.TEST_PORT || 3001)).then(({ url }) => console.log(`Servidor aislado de pruebas: ${url}`));
}
