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
    [/^\/api\/categorias\/?$/i, '/api/categorias'],
    [/^\/api\/productos\/?$/i, '/api/productos'],
    [/^\/api\/productos\/[^/]+\/?$/i, '/api/productos/:id'],
    [/^\/api\/pedidos\/?$/i, '/api/pedidos'],
    [/^\/api\/pedidos\/[^/]+\/?$/i, '/api/pedidos/:id'],
    [/^\/api\/pedidos\/[^/]+\/estado\/?$/i, '/api/pedidos/:id/estado'],
    [/^\/api\/inventario\/?$/i, '/api/inventario'],
    [/^\/api\/inventario\/producto\/[^/]+\/?$/i, '/api/inventario/producto/:id'],
    [/^\/api\/inventario\/variante\/[^/]+\/?$/i, '/api/inventario/variante/:id'],
    [/^\/api\/pagos\/?$/i, '/api/pagos'],
    [/^\/api\/pagos\/checkout\/?$/i, '/api/pagos/checkout'],
    [/^\/api\/pagos\/tarjetas-prueba\/?$/i, '/api/pagos/tarjetas-prueba'],
    [/^\/api\/pagos\/[^/]+\/?$/i, '/api/pagos/:referencia'],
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
