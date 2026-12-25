// Etiquetas fijas de ruta para los logs: nunca se registran parámetros ni query strings.
const ROUTES = [
    [/^\/$/, '/'],
    [/^\/health\/?$/i, '/health'],
    [/^\/health\/ready\/?$/i, '/health/ready'],
    [/^\/api\/auth\/health\/?$/i, '/api/auth/health'],
    [/^\/api\/auth\/?$/i, '/api/auth'],
    [/^\/api\/auth\/registro\/?$/i, '/api/auth/registro'],
    [/^\/api\/auth\/login\/?$/i, '/api/auth/login'],
    [/^\/api\/auth\/google\/?$/i, '/api/auth/google'],
    [/^\/api\/auth\/me\/?$/i, '/api/auth/me'],
    [/^\/api\/usuarios\/?$/i, '/api/usuarios'],
    [/^\/api\/usuarios\/roles\/?$/i, '/api/usuarios/roles'],
    [/^\/api\/usuarios\/[^/]+\/rol\/?$/i, '/api/usuarios/:id/rol'],
    [/^\/api\/usuarios\/[^/]+\/estado\/?$/i, '/api/usuarios/:id/estado'],
    [/^\/api\/categorias\/?$/i, '/api/categorias'],
    [/^\/api\/productos\/?$/i, '/api/productos'],
    [/^\/api\/productos\/[^/]+\/?$/i, '/api/productos/:id'],
    [/^\/api\/pedidos\/?$/i, '/api/pedidos'],
    [/^\/api\/pedidos\/datos-entrega\/?$/i, '/api/pedidos/datos-entrega'],
    [/^\/api\/repartos\/?$/i, '/api/repartos'],
    [/^\/api\/repartos\/repartidores\/?$/i, '/api/repartos/repartidores'],
    [/^\/api\/repartos\/repartidores\/[^/]+\/?$/i, '/api/repartos/repartidores/:id'],
    [/^\/api\/pedidos\/[^/]+\/?$/i, '/api/pedidos/:id'],
    [/^\/api\/pedidos\/[^/]+\/estado\/?$/i, '/api/pedidos/:id/estado'],
    [/^\/api\/inventario\/?$/i, '/api/inventario'],
    [/^\/api\/inventario\/producto\/[^/]+\/?$/i, '/api/inventario/producto/:id'],
    [/^\/api\/inventario\/variante\/[^/]+\/?$/i, '/api/inventario/variante/:id'],
    [/^\/api\/pagos\/?$/i, '/api/pagos'],
    [/^\/api\/pagos\/checkout\/?$/i, '/api/pagos/checkout'],
    [/^\/api\/pagos\/tarjetas-prueba\/?$/i, '/api/pagos/tarjetas-prueba'],
    [/^\/api\/pagos\/[^/]+\/?$/i, '/api/pagos/:referencia'],
    [/^\/api\/pedidos\/[^/]+\/entrega\/?$/i, '/api/pedidos/:id/entrega'],
    [/^\/api\/pedidos\/[^/]+\/entrega\/cotizacion\/?$/i, '/api/pedidos/:id/entrega/cotizacion'],
    [/^\/api\/pedidos\/[^/]+\/mensajes\/?$/i, '/api/pedidos/:id/mensajes'],
    [/^\/api\/avisos\/?$/i, '/api/avisos'],
    [/^\/api\/avisos\/leidos\/?$/i, '/api/avisos/leidos'],
    [/^\/api\/logs\/?$/i, '/api/logs'],
    [/^\/api\/logs\/resumen\/?$/i, '/api/logs/resumen'],
    [/^\/internal\/variantes\/?$/i, '/internal/variantes'],
    [/^\/internal\/inventario\/?$/i, '/internal/inventario'],
    [/^\/socket\.io\/?$/, '/socket.io/']
];

function routeLabel(req) {
    const path = (req.originalUrl || req.url || '').split('?')[0];
    return ROUTES.find(([pattern]) => pattern.test(path))?.[1] || '/[sin-ruta]';
}

function isHealthRoute(path) {
    return path === '/health' || path === '/health/ready' || path === '/api/auth/health';
}

module.exports = { routeLabel, isHealthRoute };
