// CORS del Gateway para las respuestas que genera él mismo (raíz, health y errores).
// Las respuestas de los servicios traen sus propios encabezados CORS a través del proxy.

function createCors(origins) {
    function allowFrontendOrigin(req, res) {
        const origin = req.headers.origin;
        if (origins.includes(origin)) {
            res.setHeader('Access-Control-Allow-Origin', origin);
            res.setHeader('Access-Control-Expose-Headers', 'X-Request-ID');
        }
        res.setHeader('Vary', 'Origin');
    }

    function preflight(req, res) {
        allowFrontendOrigin(req, res);
        res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,PUT,PATCH,POST,DELETE');
        res.vary('Access-Control-Request-Headers');
        const requestedHeaders = req.headers['access-control-request-headers'];
        if (requestedHeaders) res.setHeader('Access-Control-Allow-Headers', requestedHeaders);
        res.status(204).set('Content-Length', '0').end();
    }

    return { allowFrontendOrigin, preflight };
}

module.exports = { createCors };
