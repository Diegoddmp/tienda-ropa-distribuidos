// Adaptador HTTP del inventario: valida la entrada, delega en InventoryService y responde.
const { AppError, idEnteroValido, listaIds } = require('@tienda/shared');

class InventoryController {
    constructor({ inventoryService }) {
        this.service = inventoryService;
    }

    listar = async (_req, res) => {
        res.status(200).json(await this.service.listar());
    };

    listarPorProducto = async (req, res) => {
        const { id } = req.params;
        if (!idEnteroValido(id)) throw new AppError(400, 'ID de producto inválido');
        res.status(200).json(await this.service.listarPorProducto(id));
    };

    ajustar = async (req, res) => {
        res.locals.transaction = 'adjust_inventory';
        const { id } = req.params;
        const { stock, motivo } = req.body ?? {};

        if (!idEnteroValido(id)) throw new AppError(400, 'ID de variante inválido');
        if (!Number.isInteger(stock) || stock < 0) {
            throw new AppError(400, 'El stock debe ser un entero mayor o igual a cero');
        }
        if (stock > 2147483647) throw new AppError(400, 'El stock está fuera del rango permitido');
        if (motivo != null && (typeof motivo !== 'string' || [...motivo].length > 300)) {
            throw new AppError(400, 'El motivo debe ser texto de hasta 300 caracteres');
        }

        const variante = await this.service.ajustarStock({ varianteId: id, stock, motivo, usuarioId: req.usuario.id });
        res.status(200).json({ mensaje: 'Inventario actualizado correctamente', variante });
    };

    // ---------- Rutas /internal (otros servicios) ----------

    // GET /internal/inventario?variantes=1,2,3 → [{ variante_id, stock }]
    stockInterno = async (req, res) => {
        const ids = listaIds(req.query.variantes);
        if (!ids) throw new AppError(400, 'Lista de variantes inválida');
        res.json(await this.service.stockDeVariantes(ids));
    };

    // POST /internal/inventario  { usuario_id, variantes: [{ variante_id, producto_id, stock }] }
    stockInicial = async (req, res) => {
        res.locals.transaction = 'initial_inventory';
        const { variantes, usuario_id: usuarioId } = req.body ?? {};
        if (!Array.isArray(variantes) || !variantes.length || variantes.length > 100 ||
            !variantes.every((v) => v &&
                Number.isInteger(v.variante_id) && v.variante_id > 0 &&
                Number.isInteger(v.producto_id) && v.producto_id > 0 &&
                Number.isInteger(v.stock) && v.stock >= 0 && v.stock <= 2147483647)) {
            throw new AppError(400, 'Variantes de inventario inválidas');
        }
        if (usuarioId != null && (!Number.isSafeInteger(usuarioId) || usuarioId <= 0)) {
            throw new AppError(400, 'Usuario inválido');
        }
        const creadas = await this.service.registrarStockInicial({ variantes, usuarioId });
        res.status(201).json({ creadas });
    };

    // POST /internal/inventario/notificar → avisa a los navegadores que cambió el stock.
    notificar = (_req, res) => {
        this.service.notificarCambio();
        res.sendStatus(204);
    };
}

module.exports = { InventoryController };
