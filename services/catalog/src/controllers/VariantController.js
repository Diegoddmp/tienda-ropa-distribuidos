// Adaptador HTTP de variantes (/api/productos/:productoId/variantes).
// Los ids de la ruta ya llegan validados por routes/index.js.
const { AppError } = require('@tienda/shared');
const { datosVariante, stockInicialValido } = require('../domain/catalogRules');

class VariantController {
    constructor({ catalogQueryService, variantAdminService }) {
        this.queries = catalogQueryService;
        this.admin = variantAdminService;
    }

    // GET / y GET /:id
    listar = async (req, res) => {
        const { productoId, id } = req.params;
        const { variantes, stockDisponible } = await this.queries.listarVariantes(productoId, id ?? null);
        res.setHeader('X-Stock-Disponible', stockDisponible ? 'true' : 'false');
        res.json(id ? variantes[0] : variantes);
    };

    crear = async (req, res) => {
        const body = req.body ?? {};
        const datos = datosVariante(body);
        if (!stockInicialValido(body.stock)) throw new AppError(400, 'Stock inicial inválido');

        const { lista, variante } = await this.admin.crear({
            productoId: req.params.productoId, datos, stock: body.stock, usuarioId: req.usuario.id
        });
        res.status(lista ? 201 : 202)
            .location('/api/productos/' + variante.producto_id + '/variantes/' + variante.id)
            .json(variante);
    };

    actualizar = async (req, res) => {
        const body = req.body ?? {};
        if (Object.hasOwn(body, 'stock')) throw new AppError(400, 'El stock se ajusta mediante Sales');
        res.json(await this.admin.actualizar(req.params.productoId, req.params.id, datosVariante(body)));
    };

    desactivar = async (req, res) => {
        await this.admin.desactivar(req.params.productoId, req.params.id);
        res.sendStatus(204);
    };
}

module.exports = { VariantController };
