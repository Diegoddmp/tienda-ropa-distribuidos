// Registro declarativo de microservicios detrás del Gateway.
// Agregar un servicio nuevo = agregar una entrada aquí (principio abierto/cerrado):
// el enrutamiento, los proxies y el health check se generan a partir de esta tabla.
//
//   name       nombre lógico (aparece en logs como "upstream")
//   url        URL base del servicio (red interna)
//   prefixes   prefijos de /api que atiende
//   websocket  true si también recibe /socket.io/
//   required   true si /health/ready del Gateway depende de él
//
// Observability (/api/logs) no está en esta tabla a propósito: los logs son solo para
// administración y se consultan por la consola de administración, no por la API de la tienda.

function buildServiceRegistry({ authUrl, catalogUrl, salesUrl, realtimeUrl }) {
    const servicios = [
        { name: 'auth', url: authUrl, prefixes: ['/api/auth', '/api/usuarios'], required: true },
        { name: 'sales', url: salesUrl, prefixes: ['/api/pedidos', '/api/inventario', '/api/pagos', '/api/avisos', '/api/mensajes', '/api/repartos'], required: true },
        { name: 'catalog', url: catalogUrl, prefixes: ['/api/productos', '/api/categorias'], required: true },
        // /socket.io/ (polling y WebSocket). No es obligatorio: sin tiempo real la tienda sigue vendiendo.
        { name: 'realtime', url: realtimeUrl, prefixes: [], websocket: true, required: false }
    ];
    return servicios.filter((servicio) => servicio.url);
}

function matchesRoute(path, prefix) {
    return path === prefix || path.startsWith(prefix + '/');
}

function isSocketPath(path) {
    return path === '/socket.io/' || path === '/socket.io';
}

// Devuelve el servicio que atiende la ruta, o undefined.
function resolveService(servicios, path) {
    const ruta = path.toLowerCase();
    if (isSocketPath(path)) return servicios.find((s) => s.websocket);
    return servicios.find((s) => s.prefixes.some((prefix) => matchesRoute(ruta, prefix)));
}

module.exports = { buildServiceRegistry, resolveService, isSocketPath, matchesRoute };
