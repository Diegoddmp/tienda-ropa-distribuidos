# Logs de los servicios

Gateway, Auth, Catalog y Sales escriben JSON en consola y en archivos. Los registros incluyen `timestamp` UTC, `service`, `level`, `type`, `event` y `message`. El contexto depende del evento y se limita a valores permitidos para esa operación. El contrato HTTP de errores conserva su estructura.

## Configuración

| Variable | Predeterminada | Efecto |
|---|---|---|
| `LOG_LEVEL` | `http` | Orden de mayor a menor severidad · `error`, `warn`, `info`, `http` y `debug`. Para ver conexiones de Socket.IO y confirmaciones o reversiones de transacciones, usa `debug`. |
| `LOG_HTTP_HEALTH` | `false` | `true` incluye las solicitudes de salud en Morgan. Los cambios de disponibilidad y los fallos del proxy se registran aunque esta opción esté deshabilitada. |
| `LOG_HTTP_SOCKET` | `false` | `true` incluye el tráfico HTTP de Socket.IO, como el polling. |
| `LOG_DIR` | `logs` dentro de cada servicio en local | Directorio base de archivos. Docker usa `/app/logs`. Cada servicio escribe en su propio subdirectorio. |

Morgan registra el método, la ruta normalizada, el estado HTTP y la duración total en milisegundos al terminar la solicitud. El nivel `http` o `debug` habilita estos registros. Una ruta inexistente se registra como `/[sin-ruta]`. Las rutas con parámetros usan etiquetas como `/api/productos/:id`. Quedan fuera la URL original, su query, los cuerpos, las cookies y los encabezados de autorización. El Gateway y el servicio que atiende la petición generan sus propios registros con un `service` distinto.

Los fallos controlados de cliente o negocio se registran en `warn`. Los fallos técnicos se registran en `error` con un mensaje fijo. Los registros de negocio se emiten una vez confirmada la operación. `transaction_rollback_failed` identifica un fallo adicional al intentar la reversión. Los eventos de conexión de Socket.IO usan `debug` y excluyen el identificador del socket.

## Archivos y persistencia

| Archivo | Contenido |
|---|---|
| `application-AAAA-MM-DD.log` | Todos los niveles habilitados para ese servicio. |
| `error-AAAA-MM-DD.log` | Solo nivel `error`. |

La rotación usa días UTC, un máximo de 10 MB por archivo, compresión gzip de archivos rotados y retención de archivos durante 14 días. Los archivos de auditoría que mantiene el rotador también quedan en el volumen. Compose monta un volumen independiente por servicio en `/app/logs`. Detener o recrear un contenedor del mismo proyecto conserva su volumen. [Configuración del transporte de rotación](https://github.com/winstonjs/winston-daily-rotate-file#options) · [Middleware Morgan](https://expressjs.com/en/resources/middleware/morgan/)

## Consultar desde PowerShell

Ejecuta desde la raíz del repositorio. En un proyecto iniciado con Compose, pega:

```powershell
docker compose logs --tail 100 api-gateway
docker compose logs --tail 100 auth catalog sales
docker compose logs -f sales
```

Presiona **Ctrl+C** para dejar de seguir el log en vivo. Si usas un nombre de proyecto explícito, conserva el mismo `-p` y los mismos archivos `-f` con los que lo arrancaste. Docker Desktop muestra la consola en **Containers → proyecto → contenedor → Logs**. Los registros de esta etapa aparecen al ejecutar imágenes construidas con los cambios.

Para contar por nivel desde la consola:

```powershell
docker compose logs --no-log-prefix --tail 100 sales | node scripts/resumen-logs.cjs
```

Para consultar todos los archivos de un servicio, incluso tras detenerlo:

```powershell
$copiaLogs = Join-Path $env:TEMP ('tienda-sales-logs-' + [guid]::NewGuid().ToString('N'))
docker compose cp "sales:/app/logs/sales" $copiaLogs
node scripts/resumen-logs.cjs $copiaLogs
```

El resumen lee JSON por línea y acepta archivos comprimidos. Al recibir una carpeta cuenta los archivos `application-*`, que ya incluyen los errores. Para contar solo el archivo de errores, pasa su ruta directamente.

## Convenciones para Diego

Desde un servicio o controlador de Auth (`services/auth/src/`) importa `logger` de `src/config/logger.js` y `AppError` de `@tienda/shared`. La capa de negocio puede indicar el evento con `new AppError(status, mensaje, { logEvent })`. Usa mensajes estáticos y contexto operativo como la causa categorizada o la operación. Para futuras denegaciones con `AppError`, establece `res.locals.logEvent` antes de lanzar el error para que lo registre el middleware. Así la excepción genera un solo evento específico.

```js
const { logger } = require('../config/logger');
const { AppError } = require('@tienda/shared');

// Después de completar un inicio de sesión.
logger.info('Inicio de sesión confirmado', { type: 'security', event: 'login_succeeded' });

// Credenciales rechazadas.
res.locals.logEvent = 'login_failed';
throw new AppError(401);

// Acceso sin autenticación.
res.locals.logEvent = 'authentication_required';
throw new AppError(401);

// Acceso denegado por rol.
res.locals.logEvent = 'role_access_denied';
throw new AppError(403);
```

Los bloques representan casos independientes. Mantén fuera del registro el correo, los nombres, las contraseñas, los tokens, los identificadores de sesión y los objetos de error del proveedor.

## Pruebas

```powershell
$env:LOG_DIR = Join-Path $env:TEMP ('tienda-regresion-logs-' + [guid]::NewGuid().ToString('N'))
node --test tests/realtime.test.cjs client/test/orderTracking.test.js client/test/apiError.test.js client/test/tarjeta.test.js scripts/test-api-gateway.cjs scripts/test-catalog-errors.cjs scripts/test-logging.cjs scripts/test-auth.cjs scripts/test-pagos.cjs scripts/test-observabilidad.cjs
Remove-Item Env:LOG_DIR
```

Las compras y ajustes de esta suite usan el pool en memoria. Los archivos de log siguen siendo la fuente: Observability los copia a MongoDB para el panel de administración ([Observabilidad](OBSERVABILIDAD.md)). Para probar en Docker con puertos alternativos y un volumen ficticio, usa las [instrucciones del entorno aislado](ERRORES_HTTP.md) y conserva ese mismo proyecto al consultar sus logs.
