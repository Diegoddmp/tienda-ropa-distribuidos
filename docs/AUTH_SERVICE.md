# Auth Service

Auth escucha por defecto en `127.0.0.1:3001`. `AUTH_HOST` y `AUTH_PORT` configuran dónde escucha. `AUTH_ENV_FILE` permite indicar el archivo de variables de entorno de PostgreSQL. El Gateway usa `AUTH_URL` para reenviar `/api/auth` y sus subrutas, que se concentran en `services/auth/src/routes/index.js` (rutas) y `services/auth/src/controllers/AuthController.js`.

| Ruta | Respuesta |
|---|---|
| `GET /health` en Auth | `200` con `{"status":"ok"}` mientras el proceso responde. |
| `GET /health/ready` en Auth | Ejecuta `SELECT NOW()` en PostgreSQL y, si `REDIS_URL` está definida, `PING` en `auth-redis`. Devuelve `200` con `{"status":"ready"}` si ambas responden y `503` con el [formato uniforme de error](ERRORES_HTTP.md) si alguna falla. |
| `GET /api/auth/health` en el Gateway | Reenvía a Auth y conserva su respuesta de salud. Devuelve `502` si el proceso de Auth está detenido. |

## Bases de Auth

- **`auth-db` (PostgreSQL 17, base `auth_db`)**: tablas `roles`, `usuarios`, `direcciones`, `sesiones_revocadas` (el `jti` de cada sesión cerrada y su expiración) y `auditoria_eventos`. Las crean las migraciones de `services/auth/migrations/` al arrancar.
- **`auth-redis` (Redis 8)**: contadores de intentos de login con expiración de 60 s. No persiste nada más.

Cómo conectarse a cada una: [Conexiones y pruebas](CONEXIONES_Y_PRUEBAS.md#3-conectarse-a-las-bases).

## Esquema de `roles` y `usuarios`

### `public.roles`

| Columna | Tipo | Restricciones y valor predeterminado |
|---|---|---|
| `id` | `smallint` | Clave primaria con secuencia. |
| `nombre` | `varchar(40)` | Obligatorio y único. |
| `descripcion` | `text` | Admite nulos. |

### `public.usuarios`

| Columna | Tipo | Restricciones y valor predeterminado |
|---|---|---|
| `id` | `bigint` | Clave primaria con secuencia. |
| `rol_id` | `smallint` | Obligatorio. Referencia a `public.roles(id)`. |
| `nombre` | `varchar(100)` | Obligatorio. |
| `apellido` | `varchar(100)` | Obligatorio. Cadena vacía por defecto. |
| `correo` | `varchar(180)` | Obligatorio. El índice único `uq_usuarios_correo_insensible` aplica `lower(correo)`. |
| `password_hash` | `text` | Obligatorio. |
| `telefono` | `varchar(25)` | Admite nulos. |
| `activo` | `boolean` | Obligatorio. `true` por defecto. |
| `creado_en`, `actualizado_en` | `timestamp with time zone` | Obligatorios. `now()` por defecto. |

Auth ofrece registro, inicio de sesión, Google, revocación de sesiones y gestión de usuarios (`/api/usuarios`). La [guía de seguridad](SEGURIDAD.md) documenta el contrato vigente.
