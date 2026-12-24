// Rutas /internal para otros servicios (no pasan por el Gateway).
const { AppError, listaIds } = require('@tienda/shared');

class InternalController {
    constructor({ catalogQueryService }) {
        this.queries = catalogQueryService;
    }

    // GET /internal/variantes?ids=1,2,3 → [{ id, producto_id, nombre, precio, talla, color, activo }]
    // Sales lo usa para calcular totales con precios vigentes y para nombrar el inventario.
    variantes = async (req, res) => {
        const ids = listaIds(req.query.ids);
        if (!ids) throw new AppError(400, 'Lista de variantes inválida');
        res.json(await this.queries.datosInternosDeVariantes(ids));
    };
}

module.exports = { InternalController };
