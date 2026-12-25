// Emite la respuesta de sesión { token, usuario, permisos } a partir de una fila de usuario.
const { permisosDeRol } = require('@tienda/shared');
const { usuarioPublico } = require('../domain/user');

class SessionIssuer {
    constructor({ tokenSigner }) {
        this.signer = tokenSigner;
    }

    emitir(fila) {
        const usuario = usuarioPublico(fila);
        return { token: this.signer.firmar(usuario), usuario, permisos: permisosDeRol(usuario.rol) };
    }
}

module.exports = { SessionIssuer };
