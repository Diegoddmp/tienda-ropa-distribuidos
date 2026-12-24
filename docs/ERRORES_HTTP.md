# Contrato de errores HTTP

API Gateway, Auth, Catalog y Sales usan `AppError`, un middleware final de errores y otro para rutas inexistentes. Express 5 envía las excepciones de rutas asíncronas al middleware. El Gateway genera sus propios errores de transporte y conserva las respuestas HTTP de los servicios. Socket.IO conserva su protocolo de polling y upgrade y sus eventos de aplicación.

- `status` coincide con el código HTTP y `error` es su nombre estándar. `timestamp` se genera en UTC y en formato ISO 8601.
- `message`, `detail` y `action` contienen textos públicos en español. `mensaje` repite `message` para los consumidores existentes.
- Un `503` de disponibilidad del Gateway incluye `services` con el estado de cada destino. La respuesta exitosa de disponibilidad conserva `status: "ready"`.
- Las excepciones inesperadas producen `500` con un mensaje genérico. El cuerpo excluye SQL, códigos internos, stack traces y datos de conexión.

| Código | Cuándo se aplica |
|---|---|
| `400` | JSON mal formado, validación local, referencia inválida o dato incompatible con una restricción de PostgreSQL. El color admite hasta 50 caracteres después de recortar espacios. Se valida antes de `BEGIN`. |
| `401` y `403` | Reservados para autenticación requerida y permisos insuficientes. |
| `404` | Ruta, producto, variante o pedido inexistente. |
| `409` | Stock insuficiente o conflicto por unicidad. |
| `500` | Fallo interno inesperado. |
| `502` | El Gateway no pudo comunicarse con el servicio de destino. |
| `503` | PostgreSQL no está disponible o la comprobación de disponibilidad detectó un destino caído. |
| `504` | Se agotó el tiempo de conexión al destino o el destino dejó de responder a una solicitud HTTP. La espera de respuesta del Gateway dura 15 segundos y excluye el polling de Socket.IO. |

Catalog y Sales conservan `BEGIN`, `COMMIT`, `ROLLBACK` y `FOR UPDATE`. Si una operación falla, se conserva su error original. Si también falla `ROLLBACK`, `release(error)` indica al pool que descarte la conexión. Los eventos de venta e inventario se emiten después de `COMMIT`.

## Extensión futura en Auth

Diego puede importar `AppError` desde `@tienda/shared` en `services/auth/src/services/` o `src/controllers/`. Las rutas asíncronas pueden lanzar `new AppError(401)` o `new AppError(403)`. Para una causa conocida se puede indicar un mensaje público y un objeto opcional `{ detail, action }`. Registra las rutas y middlewares de autenticación antes de `notFound` y `errorHandler` en `services/auth/src/app.js`. Pasa las excepciones técnicas al middleware sin copiar su mensaje a `AppError`.

Al integrar con la rama de seguridad y transacciones, revisa `services/auth/server.js` si cambia el montaje de rutas, `services/api-gateway/src/routing/serviceRegistry.js` si se agrega un servicio o control de acceso, y `services/sales/src/services/OrderService.js` y `services/sales/src/services/InventoryService.js` si cambian los límites transaccionales. El alta de productos tiene su transacción en `services/catalog/src/services/ProductAdminService.js`. El código común (errores, logs, seguridad, transacciones) está en una sola copia en `packages/shared` (ver [Arquitectura](ARQUITECTURA.md)).

## Verificación local

Ejecuta desde la raíz del repositorio. Las compras, ajustes y fallos de conexión de la suite usan servidores y pools simulados.

```powershell
node --test tests/realtime.test.cjs client/test/orderTracking.test.js client/test/apiError.test.js scripts/test-api-gateway.cjs scripts/test-catalog-errors.cjs
```

Para probar HTTP desde Postman o PowerShell, usa un proyecto separado con datos de prueba y puertos distintos de los de la tienda migrada.

```powershell
$proyectoErrores = 'tienda-errores-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
$tmpErrores = Join-Path $env:TEMP $proyectoErrores
New-Item -ItemType Directory -Path $tmpErrores | Out-Null
$envErrores = Join-Path $tmpErrores 'test.env'
$overrideErrores = Join-Path $tmpErrores 'ports.yaml'
@'
services:
  frontend:
    ports: !override ["127.0.0.1:15173:5173"]
  api-gateway:
    ports: !override ["127.0.0.1:13000:3000"]
  admin-console:
    ports: !override ["127.0.0.1:15175:5175"]
'@ | Set-Content -Encoding ascii -LiteralPath $overrideErrores
@(
    ('AUTH_DB_PASSWORD=' + [guid]::NewGuid().ToString('N')),
    ('CATALOG_DB_PASSWORD=' + [guid]::NewGuid().ToString('N')),
    ('SALES_DB_PASSWORD=' + [guid]::NewGuid().ToString('N')),
    ('AUTH_REDIS_PASSWORD=' + [guid]::NewGuid().ToString('N')),
    ('CATALOG_REDIS_PASSWORD=' + [guid]::NewGuid().ToString('N')),
    ('LOGS_DB_PASSWORD=' + [guid]::NewGuid().ToString('N')),
    ('INTERNAL_TOKEN=' + [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')),
    ('JWT_SECRET=' + [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N'))
) | Set-Content -Encoding ascii -LiteralPath $envErrores
$composeErrores = @('compose', '--env-file', $envErrores, '-p', $proyectoErrores, '-f', 'compose.yaml', '-f', $overrideErrores)
docker @composeErrores up -d --build --wait
$apiErrores = 'http://localhost:13000'
curl.exe -i "$apiErrores/api/no-existe"
curl.exe -i "$apiErrores/api/inventario/producto/no-valido"
```

En Postman usa `http://localhost:13000` como URL base. Para `POST /api/productos` selecciona **Body → raw → JSON** y envía este cuerpo contra el proyecto de prueba recién creado. Debe responder `400`.

```json
{
  "categoria_id": 1,
  "nombre": "Prenda de prueba",
  "precio": 20,
  "variantes": [
    { "talla": "M", "color": "ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWXYZ", "stock": 1 }
  ]
}
```

Tras detener Auth en ese mismo proyecto, `GET /api/auth/health` puede devolver `502` si se rechaza la conexión o `504` si se agota la espera al localizar o conectar el destino. `GET /health/ready` debe devolver `503` y `GET /api/productos` debe seguir en `200`. Los casos `500` y `504` también se fuerzan con dobles de prueba en la suite.

```powershell
docker @composeErrores stop auth
curl.exe -i "$apiErrores/api/auth/health"
curl.exe -i "$apiErrores/health/ready"
curl.exe -i "$apiErrores/api/productos"
docker @composeErrores stop
```
