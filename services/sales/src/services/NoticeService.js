// Casos de uso de los avisos: cada usuario ve los suyos y la administración, además, los de la tienda.
const { PERMISOS, tienePermiso } = require('@tienda/shared');

const LIMITE = 20;
const alcanceDe = (usuario) => ({ usuarioId: usuario.id, administracion: tienePermiso(usuario, PERMISOS.PEDIDOS_VER_TODOS) });

class NoticeService {
    constructor({ noticeRepository }) {
        this.notices = noticeRepository;
    }

    async listar(usuario) {
        const alcance = alcanceDe(usuario);
        const [avisos, sinLeer] = await Promise.all([
            this.notices.listar({ ...alcance, limite: LIMITE }), this.notices.contarSinLeer(alcance)
        ]);
        return { avisos, sin_leer: sinLeer };
    }

    async marcarLeidos(usuario, hastaId) {
        const alcance = alcanceDe(usuario);
        await this.notices.marcarLeidos({ ...alcance, hastaId });
        return { sin_leer: await this.notices.contarSinLeer(alcance) };
    }
}

module.exports = { NoticeService };
