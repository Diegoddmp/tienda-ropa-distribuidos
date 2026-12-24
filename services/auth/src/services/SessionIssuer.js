// Emite la respuesta de sesión { token, usuario } a partir de una fila de usuario.
const { usuarioPublico } = require('../domain/user');

class SessionIssuer {
    constructor({ tokenSigner }) {
        this.signer = tokenSigner;
    }

    emitir(fila) {
        const usuario = usuarioPublico(fila);
        return { token: this.signer.firmar(usuario), usuario };
    }
}

module.exports = { SessionIssuer };
