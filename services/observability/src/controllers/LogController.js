// Adaptador HTTP de los logs: valida la query, delega en LogQueryService y responde.
const { leerFiltros } = require('./logQueryParser');

class LogController {
    /** @param {{ logQueryService: import('../services/LogQueryService').LogQueryService }} opciones */
    constructor({ logQueryService }) {
        this.service = logQueryService;
    }

    // GET /api/logs?desde&hasta&servicio&nivel&tipo&evento&requestId&q&pagina&limite
    listar = async (req, res) => {
        const filtros = leerFiltros(req.query, this.service.servicios);
        res.json(await this.service.listar(filtros));
    };

    // GET /api/logs/resumen?desde&hasta&servicio&requestId&q
    resumen = async (req, res) => {
        const filtros = leerFiltros(req.query, this.service.servicios);
        res.json(await this.service.resumir(filtros));
    };
}

module.exports = { LogController };
