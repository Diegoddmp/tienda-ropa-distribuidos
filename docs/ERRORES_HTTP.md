# Contrato de errores HTTP

Qué responde cada servicio cuando algo falla: el mismo formato de error en todos, con un mensaje claro y qué hacer. Parte de la documentación de la tienda Lunaria: el índice de todos los documentos está en el [README](../README.md#documentación).

API Gateway, Auth, Catalog y Sales usan `AppError`, un middleware final de errores y otro para rutas inexistentes (`packages/shared/src/errors/`). Express 5 envía las excepciones de rutas asíncronas al middleware. El Gateway genera sus propios errores de transporte y conserva las respuestas HTTP de los servicios. Socket.IO conserva su protocolo de polling y upgrade y sus eventos de aplicación.

- `status` coincide con el código HTTP y `error` es su nombre estándar. `timestamp` se genera en UTC y en formato ISO 8601.
- `message`, `detail` y `action` contienen textos públicos en español. `mensaje` repite `message` para los consumidores existentes.
- Un `503` de disponibilidad del Gateway incluye `services` con el estado de cada destino. La respuesta exitosa de disponibilidad conserva `status: "ready"`.
- Las excepciones inesperadas producen `500` con un mensaje genérico. El cuerpo excluye SQL, códigos internos, stack traces y datos de conexión.

| Código | Cuándo se aplica |
|---|---|
| `400` | JSON mal formado, validación local, referencia inválida o dato incompatible con una restricción de PostgreSQL. El color admite hasta 50 caracteres después de recortar espacios. Se valida antes de `BEGIN`. |
| `401` y `403` | Autenticación requerida y permisos insuficientes. |
| `402` | Pago rechazado por la tarjeta simulada (sin pedido ni descuento). |
| `404` | Ruta, producto, variante o pedido inexistente. |
| `405` | `POST /api/pedidos` con sesión: los pedidos se crean solo con el checkout. |
| `409` | Stock insuficiente, conflicto por unicidad o transición de estado no permitida. |
| `429` | Demasiados intentos de inicio de sesión (con `Retry-After`). |
| `500` | Fallo interno inesperado. |
| `502` | El Gateway no pudo comunicarse con el servicio de destino. |
| `503` | PostgreSQL no está disponible o la comprobación de disponibilidad detectó un destino caído. |
| `504` | Se agotó el tiempo de conexión al destino o el destino dejó de responder a una solicitud HTTP. La espera de respuesta del Gateway dura 15 segundos y excluye el polling de Socket.IO. |

Catalog y Sales conservan `BEGIN`, `COMMIT`, `ROLLBACK` y `FOR UPDATE`. Si una operación falla, se conserva su error original. Si también falla `ROLLBACK`, `release(error)` indica al pool que descarte la conexión. Los eventos de venta e inventario se emiten después de `COMMIT`.

## Cómo usar AppError en un servicio

Se importa `AppError` desde `@tienda/shared` en `services/<servicio>/src/services/` o `src/controllers/`. Las rutas asíncronas pueden lanzar `new AppError(401)` o `new AppError(403)`. Para una causa conocida se puede indicar un mensaje público y un objeto opcional `{ detail, action }`. Registra las rutas y middlewares de autenticación antes de `notFound` y `errorHandler` en `src/app.js`. Pasa las excepciones técnicas al middleware sin copiar su mensaje a `AppError`.

Al cambiar la arquitectura, revisa `services/auth/server.js` si cambia el montaje de rutas, `services/api-gateway/src/routing/serviceRegistry.js` si se agrega un servicio o control de acceso, y `services/sales/src/services/OrderService.js` y `services/sales/src/services/InventoryService.js` si cambian los límites transaccionales. Cómo probar el contrato con PowerShell y Postman: [Pruebas manuales · Contrato de errores](PRUEBAS_MANUALES.md#46-contrato-de-errores-en-un-proyecto-aparte).
