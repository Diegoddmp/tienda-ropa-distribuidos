// Crea un administrador o promueve a administrador una cuenta existente.
// Uso con Docker Compose (desde la raíz del repositorio):
//   docker compose exec -e ADMIN_CORREO=admin@tienda.test -e ADMIN_PASSWORD=Admin12345 -e ADMIN_NOMBRE=Admin auth node scripts/crear-admin.cjs
// La contraseña se guarda con bcrypt; nunca se imprime.
const { resolve } = require('node:path');
require('dotenv').config({ path: process.env.AUTH_ENV_FILE || resolve(__dirname, '../.env'), quiet: true });
const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');
const { validarRegistro } = require('../routes/auth.routes');

async function main() {
    const correo = (process.env.ADMIN_CORREO || '').trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD || '';
    const nombre = (process.env.ADMIN_NOMBRE || 'Administrador').trim();

    const error = validarRegistro({ nombre, correo, password });
    if (error) throw new Error(error);

    const hash = await bcrypt.hash(password, 10);
    const resultado = await pool.query(
        `INSERT INTO usuarios (rol_id, nombre, correo, password_hash)
         SELECT id, $1, $2, $3 FROM roles WHERE nombre = 'administrador'
         ON CONFLICT ((LOWER(correo))) DO UPDATE
            SET rol_id = EXCLUDED.rol_id,
                password_hash = EXCLUDED.password_hash,
                activo = TRUE,
                actualizado_en = NOW()
         RETURNING id`,
        [nombre, correo, hash]
    );
    if (resultado.rowCount === 0) throw new Error('No existe el rol administrador');
    console.log(`Administrador listo: ${correo} (id ${resultado.rows[0].id})`);
}

main()
    .catch((error) => {
        console.error(`No se pudo crear el administrador: ${error.message}`);
        process.exitCode = 1;
    })
    .finally(() => pool.end());
