// Adaptador HTTP de la gestión de usuarios. Las reglas viven en UserAdminService.
const { AppError, idBigintValido } = require('@tienda/shared');
const { leerFiltros } = require('../domain/userManagement');

function leerId(req) {
    if (!idBigintValido(req.params.id)) throw new AppError(400, 'ID de usuario inválido');
    return req.params.id;
}

class UserAdminController {
    constructor({ userAdminService }) {
        this.service = userAdminService;
    }

    listar = async (req, res) => {
        res.status(200).json(await this.service.listar(leerFiltros(req.query)));
    };

    listarRoles = async (_req, res) => {
        res.status(200).json(await this.service.listarRoles());
    };

    crear = async (req, res) => {
        const usuario = await this.service.crear({ body: req.body ?? {}, actorId: req.usuario.id });
        res.status(201).json({ mensaje: 'Usuario creado correctamente', usuario });
    };

    cambiarRol = async (req, res) => {
        const usuario = await this.service.cambiarRol({ id: leerId(req), rol: req.body?.rol, actorId: req.usuario.id });
        res.status(200).json({ mensaje: 'Rol actualizado correctamente', usuario });
    };

    cambiarEstado = async (req, res) => {
        const usuario = await this.service.cambiarEstado({ id: leerId(req), activo: req.body?.activo, actorId: req.usuario.id });
        res.status(200).json({ mensaje: usuario.activo ? 'Cuenta activada' : 'Cuenta desactivada', usuario });
    };
}

module.exports = { UserAdminController };
