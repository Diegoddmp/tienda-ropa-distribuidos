// Consulta /health/ready de un microservicio. Devuelve 'ready' o 'unavailable'.
const { get } = require('node:http');

async function checkDestination(url, agent) {
    if (agent) {
        return new Promise((resolve) => {
            if (url.protocol !== 'http:') { resolve('unavailable'); return; }
            const req = get(url, { agent, signal: AbortSignal.timeout(2000) }, (res) => {
                res.resume();
                resolve(res.statusCode >= 200 && res.statusCode < 300 ? 'ready' : 'unavailable');
            });
            req.on('error', () => resolve('unavailable'));
        });
    }
    try {
        const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(2500) });
        await response.body?.cancel();
        return response.ok ? 'ready' : 'unavailable';
    } catch {
        return 'unavailable';
    }
}

module.exports = { checkDestination };
