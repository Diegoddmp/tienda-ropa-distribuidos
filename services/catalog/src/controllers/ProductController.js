// Adaptador HTTP de productos: valida la entrada, delega en los servicios y responde.
const { AppError, idEnteroValido } = require('@tienda/shared');
const { datosProducto, variantesIniciales } = require('../domain/catalogRules');

class ProductController {
    constructor({ catalogQueryService, productAdminService }) {
        this.queries = catalogQueryService;
        this.admin = productAdminService;
    }

    // GET /api/productos. El stock vive en Sales: si no responde, el catálogo se muestra igual
    // con stock null y X-Stock-Disponible: false para que la tienda lo indique.
    listar = async (_req, res) => {
        const { productos, stockDisponible } = await this.queries.listarProductos();
        res.setHeader('X-Stock-Disponible', stockDisponible ? 'true' : 'false');
        res.status(200).json(productos);
    };

    // GET /api/productos/administracion (incluye desactivados y en sincronización)
    listarAdministracion = async (_req, res) => {
        const productos = await this.queries.listarAdministracion();
        res.setHeader('Cache-Control', 'no-store');
        res.json(productos);
    };

    obtener = async (req, res) => {
        validarId(req.params.id);
        res.status(200).json(await this.queries.obtenerProducto(req.params.id));
    };

    crear = async (req, res) => {
        res.locals.transaction = 'create_product';
        const body = req.body ?? {};
        // Toda la validación ocurre antes de abrir la transacción.
        const datos = datosProducto(body);
        const variantes = variantesIniciales(body.variantes);

        const { listo, producto, variantes: creadas } = await this.admin.crear({ datos, variantes, usuarioId: req.usuario.id });
        res.status(listo ? 201 : 202).json({
            mensaje: listo ? 'Producto registrado correctamente' : 'Producto registrado. Inventario pendiente de sincronización.',
            producto,
            variantes: creadas
        });
    };

    actualizar = async (req, res) => {
        validarId(req.params.id);
        const producto = await this.admin.actualizar(req.params.id, datosProducto(req.body ?? {}));
        res.status(200).json({ mensaje: 'Producto actualizado', producto });
    };

    desactivar = async (req, res) => {
        validarId(req.params.id);
        const producto = await this.admin.desactivar(req.params.id);
        res.status(200).json({ mensaje: 'Producto desactivado correctamente', producto });
    };
}

function validarId(id) {
    if (!idEnteroValido(id)) throw new AppError(400, 'ID inválido');
}

module.exports = { ProductController };
