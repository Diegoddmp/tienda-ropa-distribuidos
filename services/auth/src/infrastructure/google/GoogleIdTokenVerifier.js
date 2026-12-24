// Adaptador de Google Identity: verifica el ID token (OpenID Connect) que envía el cliente.
// Comprueba firma, emisor, expiración y audiencia (Client ID).
// Los servicios dependen de "un verificador" con verificar(credential) → payload; en pruebas
// se sustituye por FunctionGoogleVerifier.
const { OAuth2Client } = require('google-auth-library');
const { AppError } = require('@tienda/shared');

class GoogleIdTokenVerifier {
    /** @param {{ clientId?: () => string | undefined, cliente?: OAuth2Client }} [opciones] */
    constructor({ clientId = () => process.env.GOOGLE_CLIENT_ID, cliente = new OAuth2Client() } = {}) {
        this.clientId = clientId;
        this.cliente = cliente;
    }

    async verificar(credential) {
        const clientId = this.clientId();
        if (!clientId) {
            throw new AppError(503, 'El inicio de sesión con Google no está configurado', {
                action: 'Configure GOOGLE_CLIENT_ID en el servicio Auth.'
            });
        }
        try {
            const ticket = await this.cliente.verifyIdToken({ idToken: credential, audience: clientId });
            return ticket.getPayload();
        } catch {
            throw new AppError(401, 'No se pudo verificar la cuenta de Google', { action: 'Intente nuevamente.' });
        }
    }
}

// Envuelve una función async (credential) → payload con la misma interfaz (útil en pruebas).
class FunctionGoogleVerifier {
    constructor(fn) {
        this.fn = fn;
    }

    verificar(credential) {
        return this.fn(credential);
    }
}

module.exports = { GoogleIdTokenVerifier, FunctionGoogleVerifier };
