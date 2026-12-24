// Adaptador de hash de contraseñas con bcrypt.
const bcrypt = require('bcryptjs');

const COSTO_BCRYPT = 10;

class BcryptPasswordHasher {
    constructor({ costo = COSTO_BCRYPT } = {}) {
        this.costo = costo;
        // Hash válido de una contraseña que nadie conoce. Se compara cuando el correo no existe
        // para que el login tarde lo mismo y no revele qué correos están registrados.
        this.hashFicticio = bcrypt.hashSync('contraseña-que-no-existe', costo);
    }

    hash(password) {
        return bcrypt.hash(password, this.costo);
    }

    comparar(password, hash) {
        return bcrypt.compare(password, hash);
    }
}

module.exports = { BcryptPasswordHasher, COSTO_BCRYPT };
