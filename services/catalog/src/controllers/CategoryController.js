// Adaptador HTTP de categorías. El id de la ruta ya llega validado por routes/index.js.
const { datosCategoria } = require('../domain/catalogRules');

class CategoryController {
    constructor({ categoryService }) {
        this.service = categoryService;
    }

    listar = async (_req, res) => {
        res.json(await this.service.listar());
    };

    obtener = async (req, res) => {
        res.json(await this.service.obtener(req.params.id));
    };

    crear = async (req, res) => {
        const categoria = await this.service.crear(datosCategoria(req.body ?? {}));
        res.status(201).location('/api/categorias/' + categoria.id).json(categoria);
    };

    actualizar = async (req, res) => {
        res.json(await this.service.actualizar(req.params.id, datosCategoria(req.body ?? {})));
    };

    eliminar = async (req, res) => {
        await this.service.eliminar(req.params.id);
        res.sendStatus(204);
    };
}

module.exports = { CategoryController };
