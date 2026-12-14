# Seguridad, autenticación y transacciones

## Arquitectura

Auth es el único servicio que **emite** tokens. Catalog y Sales los **verifican** por su cuenta con el mismo `JWT_SECRET`, sin consultar a Auth en cada petición. Es autenticación sin estado (*stateless*): si Auth se cae, las sesiones ya iniciadas siguen funcionando en Catalog y Sales.

```
Navegador ──Authorization: Bearer <JWT>──▶ API Gateway :3000 ──▶ Auth    (firma JWT, bcrypt, Google)
                                                             ├─▶ Catalog (verifica JWT, rol admin para escribir)
                                                             └─▶ Sales   (verifica JWT, dueño/rol, Socket.IO)
```

El Gateway reenvía el encabezado `Authorization` sin modificarlo. Cada servicio vuelve a validar el token aunque esté en la red interna (defensa en profundidad).

| Archivo | Función |
|---|---|
| `services/auth/routes/auth.routes.js` | Registro, login, Google y `/me` |
| `services/auth/lib/tokens.js` | Firma del JWT (solo en Auth) |
| `services/*/lib/auth.js` | Verificación del JWT y middlewares `requerirAutenticacion`, `requerirRol`, `soloAdministrador` (una copia por servicio) |
| `services/sales/sockets/pedidosSocket.js` | Autenticación del handshake y salas de Socket.IO |
| `services/auth/scripts/crear-admin.cjs` | Crea o promueve un administrador |

## Variables de entorno (`.env` en la raíz)

| Variable | Uso |
|---|---|
| `JWT_SECRET` | Obligatoria, mínimo 32 caracteres. La misma para Auth, Catalog y Sales. Genérala con `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. |
| `JWT_EXPIRES_IN` | Duración del token. Por defecto `2h`. |
| `GOOGLE_CLIENT_ID` | Client ID de Google Cloud (es público). El *client secret* **no** se usa ni se guarda. Debe tener `http://localhost:5173` en «Orígenes autorizados de JavaScript». Auth necesita salida a Internet para descargar las llaves públicas de Google: por eso es el único servicio en la red `auth_salida`. |

## Endpoints de Auth

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `POST /api/auth/registro` | `{ nombre, apellido?, correo, password }` | `201 { token, usuario }`. Siempre crea rol `cliente`. `409` si el correo existe. |
| `POST /api/auth/login` | `{ correo, password }` | `200 { token, usuario }`. `401` con el mismo mensaje si el correo o la clave fallan. `403` si la cuenta está desactivada. |
| `POST /api/auth/google` | `{ credential }` (ID token de Google) | `201` la primera vez (crea la cuenta), luego `200`. |
| `GET /api/auth/me` | — (requiere token) | `200 { usuario }` |

Reglas de contraseña: 8 a 72 bytes, con letras y números. Se guarda con **bcryptjs** (costo 10). El login compara contra un hash ficticio cuando el correo no existe, para que el tiempo de respuesta no revele qué correos están registrados.

**OAuth 2.0 / OpenID Connect con Google:** el frontend muestra el botón de Google Identity Services y recibe un *ID token* (JWT firmado por Google). Auth lo verifica con `google-auth-library`: firma, emisor, expiración y que la audiencia sea nuestro `GOOGLE_CLIENT_ID`. Exige `email_verified`. Luego busca o crea al usuario y emite **nuestro propio JWT**. Las cuentas creadas con Google no tienen contraseña local.

**Cierre de sesión:** como el JWT no tiene estado, cerrar sesión consiste en que el frontend borre el token. El token deja de servir al expirar.

### Contenido del JWT

```json
{ "sub": "2", "rol": "cliente", "nombre": "Ana", "iss": "tienda-auth", "iat": 1797281000, "exp": 1797288200 }
```

Se firma con HS256. La verificación fija el algoritmo y el emisor, así que un token `alg: none` o de otro emisor se rechaza.

## Matriz de permisos

| Ruta | Público | Cliente | Administrador |
|---|---|---|---|
| `GET /api/productos`, `/api/categorias`, `/api/inventario/*` | ✅ | ✅ | ✅ |
| `POST/PUT/DELETE /api/productos` | 401 | 403 | ✅ |
| `PATCH /api/inventario/variante/:id` | 401 | 403 | ✅ |
| `POST /api/pedidos` | 401 | ✅ (queda a su nombre) | ✅ |
| `GET /api/pedidos` | 401 | Solo los suyos | Todos |
| `GET /api/pedidos/:id` | 401 | Solo los suyos (403 si es ajeno) | ✅ |
| `PATCH /api/pedidos/:id/estado` | 401 | Solo cancelar uno suyo en `pendiente` | Cualquier transición válida |

## Socket.IO

El cliente envía el token en el handshake: `io(url, { auth: { token } })`.

- Sin token, la conexión es anónima y solo recibe `inventory:update`, que el catálogo necesita y no contiene datos personales.
- Con un token válido, el socket entra a la sala `usuario:<id>`. Si es administrador, también entra a `admins`.
- Con un token inválido o expirado, la conexión se rechaza con `connect_error` y el mensaje `No autorizado`.
- `order:new` y `order:status` se envían solo a `admins` y a la sala del dueño del pedido. Antes se enviaban a todos, con el nombre del cliente incluido.

## Transacciones (Tema 6)

### Compra con pago (`POST /api/pagos/checkout`) y sin pago (`POST /api/pedidos`)

Sales pide antes a Catalog los precios vigentes (`/internal/variantes`) y calcula el total en el servidor. Luego, en una sola transacción de `sales_db`: `BEGIN` → (checkout: reserva de la `Idempotency-Key` en `pagos`) → `SELECT … FOR UPDATE` de `inventario` en orden de `variante_id` → validación de stock → `INSERT` del pedido con `usuario_id` → descuento de stock → `detalle_pedido` → `movimientos_inventario` (`SALIDA`, con usuario) → (checkout: pago `aprobado` con el id del pedido) → `COMMIT`. Detalles del pago en [Pagos simulados](PAGOS_SIMULADOS.md). Ante cualquier error se hace `ROLLBACK`. Los eventos se emiten después del `COMMIT`.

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
node --test backend/test/realtime.test.cjs client/test/orderTracking.test.js client/test/apiError.test.js scripts/test-api-gateway.cjs scripts/test-catalog-errors.cjs scripts/test-logging.cjs scripts/test-auth.cjs
```
