# Seguridad, autenticación y transacciones

## Arquitectura

Auth emite los JWT. Catalog, Sales, Realtime y Observability comprueban firma, emisor, audiencia y expiración, y usan `SESSION_AUTH_URL` para verificar la cuenta y la revocación en Auth. Las rutas públicas siguen disponibles cuando no se puede comprobar la sesión. Las protegidas responden `503` hasta que Auth se recupere.

```
Navegador ──Authorization: Bearer <JWT>──▶ API Gateway :3000 ──▶ Auth    (firma JWT, bcrypt, Google)
                                                             ├─▶ Catalog (verifica JWT, rol admin para escribir)
                                                             ├─▶ Sales   (verifica JWT, dueño/rol)
                                                             └─▶ Realtime (Socket.IO: verifica JWT en el handshake)
```

El Gateway reenvía el encabezado `Authorization` sin modificarlo. Cada servicio vuelve a validar el token aunque esté en la red interna (defensa en profundidad).

| Archivo | Función |
|---|---|
| `services/auth/src/routes/index.js` (rutas) y `services/auth/src/controllers/AuthController.js` | Registro, login, Google y `/me` |
| `services/auth/src/infrastructure/security/JwtTokenSigner.js` | Firma del JWT (solo en Auth) |
| `packages/shared/src/security/` | Verificación del JWT y middlewares `requerirAutenticacion`, `requerirPermiso` y `conPermiso`, y la tabla de roles y permisos (una sola copia para todos los servicios) |
| `services/realtime/src/infrastructure/socketServer.js` | Autenticación del handshake y salas de Socket.IO |
| `services/auth/scripts/crear-admin.cjs` | Crea o promueve un administrador |

## Variables de entorno (`.env` en la raíz)

| Variable | Uso |
|---|---|
| `JWT_SECRET` | Obligatoria, mínimo 32 caracteres. La misma para Auth, Catalog, Sales y Observability. Genérala con `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. |
| `JWT_EXPIRES_IN` | Duración del token. Por defecto `30m`. |
| `GOOGLE_CLIENT_ID` | Client ID de Google Cloud (es público). El *client secret* **no** se usa ni se guarda. Debe tener `http://localhost:5173` en «Orígenes autorizados de JavaScript». Auth necesita salida a Internet para descargar las llaves públicas de Google: por eso es el único servicio en la red `auth_salida`. |
| `AUTH_REDIS_PASSWORD` | Obligatoria en Docker. Contraseña de `auth-redis`, donde Auth guarda los intentos de login. Compose arma con ella `REDIS_URL`. |

## Endpoints de Auth

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `POST /api/auth/registro` | `{ nombre, apellido?, correo, password }` | `201 { token, usuario, permisos }`. Siempre crea rol `cliente`. `409` si el correo existe. |
| `POST /api/auth/login` | `{ correo, password }` | `200 { token, usuario, permisos }`. `401` con el mismo mensaje si el correo o la clave fallan. `403` si la cuenta está desactivada. |
| `POST /api/auth/google` | `{ credential }` (ID token de Google) | `201` la primera vez (crea la cuenta), luego `200`. |
| `POST /api/auth/logout` | — (requiere token) | `204`; revoca la sesión actual en PostgreSQL. |
| `GET /api/auth/me` | — (requiere token) | `200 { usuario, permisos }` |

Reglas de contraseña: 8 a 72 bytes, con letras y números. Se guarda con **bcryptjs** (costo 10). El login compara contra un hash ficticio cuando el correo no existe, para que el tiempo de respuesta no revele qué correos están registrados.

**OAuth 2.0 / OpenID Connect con Google:** el frontend muestra el botón de Google Identity Services y recibe un *ID token* (JWT firmado por Google). Auth lo verifica con `google-auth-library`: firma, emisor, expiración y que la audiencia sea nuestro `GOOGLE_CLIENT_ID`. Exige `email_verified`. Luego busca o crea al usuario y emite **nuestro propio JWT**. Las cuentas creadas con Google no tienen contraseña local.

**Cierre de sesión.** El navegador elimina la sesión de la pestaña y solicita a Auth revocar el identificador `jti`. Si la red impide completar la solicitud, la sesión se cierra localmente y los tokens emitidos expiran según su duración. Volver a iniciar sesión genera otro `jti`.

### Contenido del JWT

```json
{ "sub": "2", "rol": "cliente", "nombre": "Ana", "iss": "tienda-auth", "aud": "tienda-api", "jti": "e83215eb-4ed9-4f80-911a-be65654eea4a", "iat": 1797281000, "exp": 1797288200 }
```

La verificación fija HS256, el emisor y la audiencia `tienda-api`, y requiere expiración y `jti`. Auth limita login por correo e IP durante una ventana de 60 segundos. Responde `429` y `Retry-After` cuando se alcanza el límite. El Gateway reemplaza el encabezado interno de IP. Los contadores viven en `auth-redis` (claves `auth:login:ip:<ip>` y `auth:login:cuenta:<correo>`, con expiración de 60 s), así que el límite es el mismo para todas las réplicas de Auth y no se reinicia al reiniciar el servicio. Si Redis no responde, Auth usa un contador en memoria y registra `dependency_unavailable`; sin `REDIS_URL` (arranque local) usa siempre memoria. Cómo ver los contadores: [Conexiones y pruebas](CONEXIONES_Y_PRUEBAS.md#32-redis-auth-redis-catalog-redis).

## Roles y permisos

Los servicios comprueban **permisos**, no roles. La relación rol → permisos está en un solo archivo, `packages/shared/src/security/permissions.js`:

| Permiso | Cliente | Administrador |
|---|:-:|:-:|
| `panel:acceder` | – | ✅ |
| `pedidos:ver-todos` | – | ✅ |
| `pedidos:despachar` (preparar, repartos y repartidores) | – | ✅ |
| `pedidos:entregar` (de cualquier cliente) | – | ✅ |
| `pedidos:cancelar` (de cualquier cliente) | – | ✅ |
| `pagos:ver-todos` | – | ✅ |
| `inventario:ajustar` | – | ✅ |
| `catalogo:gestionar` | – | ✅ |
| `usuarios:gestionar` | – | ✅ |
| `logs:ver` | – | ✅ |

La tienda vende solo en línea, por eso hay dos roles: el **cliente** compra y paga, y el **administrador** despacha. Quien se registra siempre es cliente; solo un administrador puede cambiar un rol.

Con su propio pedido y sin ningún permiso, el dueño puede cancelarlo mientras está `pendiente` y confirmar que lo recibió (`entregado`) cuando el repartidor ya llegó. Esas reglas están en `services/sales/src/domain/orderPermissions.js`.

**Agregar un rol:** una migración en `services/auth/migrations/` que inserte la fila en `roles`, y su entrada en `permissions.js`. No hay que tocar rutas ni servicios; sí reconstruir las imágenes, porque todas incluyen `packages/shared`.

### Gestión de usuarios

Requiere `usuarios:gestionar`. El Gateway reenvía `/api/usuarios` a Auth.

| Método y ruta | Cuerpo o filtros | Respuesta |
|---|---|---|
| `GET /api/usuarios` | `buscar`, `rol`, `activo`, `pagina`, `limite` (máx. 100) | `200 { usuarios, total, pagina, limite }` |
| `GET /api/usuarios/roles` | — | `200 [{ nombre, descripcion, permisos }]` |
| `POST /api/usuarios` | `{ nombre, apellido?, correo, password, rol }` | `201 { usuario }`. `409` si el correo existe. |
| `PATCH /api/usuarios/:id/rol` | `{ rol }` | `200 { usuario }` |
| `PATCH /api/usuarios/:id/estado` | `{ activo }` | `200 { usuario }` |

- Nadie puede cambiar su propio rol ni estado, y la tienda siempre conserva un administrador activo (`409`). Las filas de administradores se bloquean con `FOR UPDATE`, así que dos cambios simultáneos no rompen la regla.
- Un cambio de rol o una desactivación invalida los tokens anteriores en la siguiente petición (`401`).
- Cada cambio queda en `auditoria_eventos` de `auth_db`, en la misma transacción.

## Matriz de permisos

| Ruta | Público | Cliente | Administrador |
|---|---|---|---|
| `GET /api/productos`, `/api/categorias`, `/api/inventario/*` | ✅ | ✅ | ✅ |
| `POST/PUT/DELETE /api/productos` | 401 | 403 | ✅ |
| `PATCH /api/inventario/variante/:id` | 401 | 403 | ✅ |
| `POST /api/pedidos` | 401 | 405 | 405 |
| `POST /api/pagos/checkout` | 401 | ✅ | ✅ |
| `GET /api/pedidos` | 401 | Solo los suyos | Todos |
| `GET /api/pedidos/:id` | 401 | Solo los suyos (403 si es ajeno) | ✅ |
| `GET·PATCH /api/pedidos/:id/entrega` | 401 | Solo el propio | ✅ |
| `GET·POST /api/mensajes`, `PATCH /api/mensajes/leidos` | 401 | Solo su propia conversación con la tienda | ✅ |
| `GET /api/mensajes/conversaciones`, `GET·POST /api/mensajes/clientes/:id` | 401 | 403 | ✅ |
| `GET /api/pedidos/datos-entrega` | 401 | Solo su última dirección | ✅ |
| `/api/repartos`, `/api/repartos/repartidores` | 401 | 403 | ✅ |
| `GET /api/avisos`, `PATCH /api/avisos/leidos` | 401 | Solo los propios | ✅ |
| `PATCH /api/pedidos/:id/estado` | 401 | Con uno suyo: cancelar en `pendiente` o confirmar la entrega cuando el repartidor llegó | Transiciones válidas, salvo `enviado`: solo con un reparto |

## Socket.IO

Los WebSockets los atiende el servicio **Realtime**, no Sales. Sales publica cada evento en el bus (`event-bus`, Redis en la red privada `events`) con las salas de destino, y Realtime lo entrega. El bus tiene contraseña (`EVENT_BUS_PASSWORD`) y solo lo ven Sales y Realtime.

El cliente envía el token en el handshake: `io(url, { auth: { token }, transports: ["websocket"] })`.

- Sin token, la conexión es anónima y solo recibe `inventory:update`, que el catálogo necesita y no contiene datos personales.
- Con un token válido, el socket entra a la sala `usuario:<id>`. Si es administrador, también entra a `admins`.
- Con un token inválido o expirado, la conexión se rechaza con `connect_error` y el mensaje `No autorizado`.
- Las conexiones autenticadas se cierran al expirar el JWT. Con Auth disponible, Realtime verifica su revocación cada 15 segundos.
- `order:new` y `order:status` se envían solo a `admins` y a la sala del dueño del pedido. Antes se enviaban a todos, con el nombre del cliente incluido.

## Transacciones (Tema 6)

### Compra con pago (`POST /api/pagos/checkout`)

Sales pide antes a Catalog los precios vigentes (`/internal/variantes`) y calcula el total en el servidor. Luego, en una sola transacción de `sales_db`: `BEGIN` → reserva de la `Idempotency-Key` en `pagos` → `SELECT … FOR UPDATE` de `inventario` en orden de `variante_id` → validación de stock → `INSERT` del pedido con `usuario_id` → descuento de stock → `detalle_pedido` → `movimientos_inventario` (`SALIDA`, con usuario) → pago `aprobado` con el id del pedido → `COMMIT`. Detalles del pago en [Pagos simulados](PAGOS_SIMULADOS.md). Ante cualquier error se hace `ROLLBACK`. Los eventos se emiten después del `COMMIT`.

### Cambio de estado y cancelación (`PATCH /api/pedidos/:id/estado`)

Estados permitidos:

```
pendiente ──▶ preparando ──▶ enviado ──▶ entregado
    │             │
    └──▶ cancelado ◀┘          (entregado y cancelado son finales)
```

En una sola transacción: `SELECT … FOR UPDATE` del pedido → validación de permisos y de la transición (`409` si no se permite) → `UPDATE` del estado y de `actualizado_en` → `historial_estado_pedido` (quién y cuándo). Si el nuevo estado es `cancelado`, además: `FOR UPDATE` de `inventario` en orden de `variante_id` → devolución de stock → `movimientos_inventario` (`DEVOLUCION`) → pago aprobado a `reembolsado` → `COMMIT`.

- **Atomicidad:** si falla cualquier paso, `ROLLBACK` deja el pedido y el stock como estaban.
- **Aislamiento y concurrencia:** el bloqueo del pedido serializa dos cancelaciones simultáneas. La segunda ve `cancelado` y recibe `409`, así que el stock no se devuelve dos veces.
- **Sin interbloqueos:** compra y cancelación bloquean las variantes en el mismo orden (por id).
- **Consistencia:** `CHECK (stock >= 0)` y las transiciones validadas impiden estados imposibles.
- **Durabilidad:** después del `COMMIT`, PostgreSQL garantiza que los cambios persisten.

## Puesta en marcha

1. Completa `JWT_SECRET` (y `GOOGLE_CLIENT_ID`) en el `.env` de la raíz.
2. `docker compose up -d --build --wait`
3. Crea el administrador:
   ```powershell
   docker compose exec -e ADMIN_CORREO=admin@tienda.test -e ADMIN_PASSWORD=Admin12345 -e ADMIN_NOMBRE=Admin auth node scripts/crear-admin.cjs
   ```
4. Prueba de punta a punta (crea datos ficticios):
   ```powershell
   node scripts/e2e-seguridad.mjs
   ```
5. En Postman, importa `docs/postman/Tienda-Seguridad.postman_collection.json`. Ejecuta primero «Login admin» y «Registro cliente»: los tokens se guardan solos en variables de la colección.

## Pruebas automatizadas

```powershell
node --test tests/realtime.test.cjs client/test/orderTracking.test.js client/test/apiError.test.js client/test/tarjeta.test.js scripts/test-api-gateway.cjs scripts/test-catalog-errors.cjs scripts/test-logging.cjs scripts/test-auth.cjs scripts/test-pagos.cjs scripts/test-observabilidad.cjs
```
