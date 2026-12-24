// Crea un administrador o promueve a administrador una cuenta existente.
// Uso con Docker Compose (desde la raíz del repositorio):
//   docker compose exec -e ADMIN_CORREO=admin@tienda.test -e ADMIN_PASSWORD=Admin12345 -e ADMIN_NOMBRE=Admin auth node scripts/crear-admin.cjs
// La contraseña se guarda con bcrypt; nunca se imprime.
const { resolve } = require('node:path');
require('dotenv').config({ path: process.env.AUTH_ENV_FILE || resolve(__dirname, '../.env'), quiet: true });
const { createPool } = require('@tienda/shared');
const { logger } = require('../src/config/logger');
const { validarRegistro } = require('../src/domain/registration');
const { UserRepository } = require('../src/repositories/UserRepository');
const { BcryptPasswordHasher } = require('../src/infrastructure/security/BcryptPasswordHasher');

const pool = createPool({ logger });

async function main() {
    const correo = (process.env.ADMIN_CORREO || '').trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD || '';
    const nombre = (process.env.ADMIN_NOMBRE || 'Administrador').trim();

    const error = validarRegistro({ nombre, correo, password });
    if (error) throw new Error(error);

    const passwordHash = await new BcryptPasswordHasher().hash(password);
    const id = await new UserRepository({ pool }).crearOPromoverAdministrador({ nombre, correo, passwordHash });
    if (id === null) throw new Error('No existe el rol administrador');
    console.log(`Administrador listo: ${correo} (id ${id})`);
}

main()
    .catch((error) => {
        console.error(`No se pudo crear el administrador: ${error.message}`);
        process.exitCode = 1;
    })
    .finally(() => pool.end());
