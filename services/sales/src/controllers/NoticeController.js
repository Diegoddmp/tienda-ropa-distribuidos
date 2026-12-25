// Adaptador HTTP de los avisos del usuario.
const { AppError, idBigintValido } = require('@tienda/shared');

class NoticeController {
    constructor({ noticeService }) {
        this.service = noticeService;
    }

    listar = async (req, res) => {
        res.status(200).json(await this.service.listar(req.usuario));
    };

    marcarLeidos = async (req, res) => {
        const hasta = String(req.body?.hasta ?? '');
        if (!idBigintValido(hasta)) throw new AppError(400, 'Indique hasta qué aviso se leyó');
        res.status(200).json(await this.service.marcarLeidos(req.usuario, hasta));
    };
}

module.exports = { NoticeController };
