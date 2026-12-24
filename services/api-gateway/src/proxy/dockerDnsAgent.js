// Agente HTTP que resuelve nombres con el DNS interno de Docker (127.0.0.11).
// Consultas A independientes: un servicio caído no ocupa los hilos de getaddrinfo,
// y cada conexión consulta la IP actual del contenedor tras un reinicio de Compose.
const { Agent } = require('node:http');
const { Resolver } = require('node:dns');

function createDockerDnsAgent() {
    const dns = new Resolver({ timeout: 600, tries: 1 });
    dns.setServers(['127.0.0.11']);
    return new Agent({
        keepAlive: false,
        lookup(host, options, callback) {
            dns.resolve4(host, (error, ips) => {
                if (error) return callback(error);
                callback(null, options.all ? ips.map((address) => ({ address, family: 4 })) : ips[0], 4);
            });
        }
    });
}

module.exports = { createDockerDnsAgent };
