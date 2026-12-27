# Logs y observabilidad

Cómo registra cada servicio lo que pasa, cómo esos registros llegan a MongoDB y cómo se ven en la consola de administración. Parte de la documentación de la tienda Lunaria: el índice de todos los documentos está en el [README](../README.md#documentación).

## Logs de los servicios

Gateway, Auth, Catalog, Sales y Realtime escriben JSON en consola y en archivos (`packages/shared/src/logging/`: Winston con rotación diaria y Morgan para HTTP). Los registros incluyen `timestamp` UTC, `service`, `level`, `type`, `event` y `message`. El contexto depende del evento y se limita a valores permitidos para esa operación. El contrato HTTP de errores conserva su estructura.

| Variable | Predeterminada | Efecto |
|---|---|---|
| `LOG_LEVEL` | `http` | Orden de mayor a menor severidad · `error`, `warn`, `info`, `http` y `debug`. Para ver conexiones de Socket.IO y confirmaciones o reversiones de transacciones, usa `debug`. |
| `LOG_HTTP_HEALTH` | `false` | `true` incluye las solicitudes de salud en Morgan. Los cambios de disponibilidad y los fallos del proxy se registran aunque esta opción esté deshabilitada. |
| `LOG_HTTP_SOCKET` | `false` | `true` incluye el tráfico HTTP de Socket.IO, como el polling. |
| `LOG_DIR` | `logs` dentro de cada servicio en local | Directorio base de archivos. Docker usa `/app/logs`. Cada servicio escribe en su propio subdirectorio. |

Morgan registra el método, la ruta normalizada, el estado HTTP y la duración total en milisegundos al terminar la solicitud. El nivel `http` o `debug` habilita estos registros. Una ruta inexistente se registra como `/[sin-ruta]`. Las rutas con parámetros usan etiquetas como `/api/productos/:id`. Quedan fuera la URL original, su query, los cuerpos, las cookies y los encabezados de autorización. El Gateway y el servicio que atiende la petición generan sus propios registros con un `service` distinto.

Los fallos controlados de cliente o negocio se registran en `warn`. Los fallos técnicos se registran en `error` con un mensaje fijo. Los registros de negocio se emiten una vez confirmada la operación. `transaction_rollback_failed` identifica un fallo adicional al intentar la reversión. Los eventos de conexión de Socket.IO usan `debug` y excluyen el identificador del socket.

| Archivo | Contenido |
|---|---|
| `application-AAAA-MM-DD.log` | Todos los niveles habilitados para ese servicio. |
| `error-AAAA-MM-DD.log` | Solo nivel `error`. |

La rotación usa días UTC, un máximo de 10 MB por archivo, compresión gzip de archivos rotados y retención de archivos durante 14 días. Los archivos de auditoría que mantiene el rotador también quedan en el volumen. Compose monta un volumen independiente por servicio en `/app/logs`. Detener o recrear un contenedor del mismo proyecto conserva su volumen. [Configuración del transporte de rotación](https://github.com/winstonjs/winston-daily-rotate-file#options) · [Middleware Morgan](https://expressjs.com/en/resources/middleware/morgan/)

### Convenciones de logs (para Diego y el resto del equipo)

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

## Consola de administración (separada de la tienda)

Los logs **no se ven dentro de la tienda**. Se consultan en la **consola de administración**, una aplicación separada que se abre en otra ventana: `http://localhost:5175`. Muestra indicadores calculados con los logs reales de Winston y Morgan. No usa Grafana, Loki, Prometheus ni datos inventados.

```
Clientes ──▶ frontend :5173 ──▶ API Gateway :3000 ──▶ Auth, Catalog, Sales        (sin /api/logs)

Administrador ──▶ admin-console :5175 (nginx) ──red admin──▶ Auth          (login, /me, logout)
                                                      └────▶ Observability (/api/logs) ──▶ logs-db
```

| | Tienda (`client/`) | Consola (`admin-console/`) |
|---|---|---|
| Contenedor | `frontend` | `admin-console` |
| Dirección | `localhost:5173` | `localhost:5175` |
| Logs | ninguno: ni rutas, ni enlaces, ni código | panel completo de logs |
| API | Gateway público `:3000` (`/api/logs` responde `404`) | su propio nginx, que solo reenvía `/api/auth/login`, `/api/auth/me`, `/api/auth/logout` y `/api/logs`; cualquier otra ruta responde `404` |
| Sesión | la de la tienda | propia (otro origen); solo entra el rol `administrador` |

Hay tres barreras: la consola rechaza el login de un cliente (y revoca ese token), su nginx no reenvía nada fuera de esas rutas, y Observability vuelve a exigir un JWT de administrador en cada consulta. La red `admin` es privada (`internal: true`) y solo une la consola con Auth y Observability.

El código de la consola está en `admin-console/src/`: `app/App.jsx` (sesión), `auth/` (login de administrador), `logs/PanelLogs.jsx` (panel) y `nginx.conf` (gateway de administración).

## Cómo funciona Observability

- El servicio `observability` (puerto interno 3004) monta en **solo lectura** los volúmenes de logs de los servicios (`/logs/<servicio>`). No escribe en ellos.
- **Ingesta a MongoDB.** Cada 5 s (`LOG_INGEST_INTERVAL_MS`) el `LogIngestor` lee lo nuevo de cada archivo JSON diario, incluidos los rotados y comprimidos (`.gz`), y lo guarda en la base `observability` de `logs-db` (MongoDB 8), colección `logs`, un documento por registro. En `ingest_offsets` anota hasta qué byte leyó cada archivo, así que un reinicio continúa donde quedó y no duplica registros.
- **Consultas.** Los filtros, la paginación y los indicadores se calculan en MongoDB con índices sobre `timestamp`, `service`, `level`, `event` y `requestId`. Un índice TTL borra los documentos con más de 14 días, la misma retención que los archivos.
- **Sin MongoDB.** Si `MONGO_URL` no está definida (por ejemplo, al arrancar el servicio fuera de Docker), Observability lee los archivos directamente con el mismo formato de respuesta. Ambas implementaciones cumplen el contrato `LogStore` (patrón Strategy) y una prueba comprueba que devuelven el mismo JSON.
- **Disponibilidad.** `/health/ready` de Observability hace `ping` a MongoDB y responde `503` si no contesta. El Gateway de la tienda no depende de Observability: si falla, la tienda sigue vendiendo y la consola responde `502` con el formato uniforme de error.
- Las rutas `GET /api/logs` y `GET /api/logs/resumen` se consultan **solo desde la consola** y **solo responden a administradores** (JWT con rol `administrador`; `401` sin token, `403` para clientes).
- Las solicitudes se cuentan solo en el Gateway de la tienda, para no contar dos veces la misma petición. Se excluyen `/health` y Socket.IO. Las consultas de la consola no entran en esos indicadores porque no pasan por el Gateway. Los criterios de conteo están en `services/observability/src/domain/logSummary.js`.
- **Request ID**: el Gateway genera un `X-Request-ID` por petición y lo propaga a los servicios y a las llamadas internas (Sales → Catalog, Catalog → Sales). Cada línea de log lo incluye, de modo que una compra se puede seguir de punta a punta. La respuesta expone el encabezado al navegador.

**Qué muestra la consola:**

- Indicadores: solicitudes, respuestas fallidas (4xx/5xx), errores, advertencias, latencia p95 y pagos simulados aprobados y rechazados.
- Solicitudes en el tiempo (exitosas y fallidas), errores y advertencias por intervalo, y tiempo de respuesta promedio.
- Registros por nivel y por servicio, eventos de negocio y seguridad, y rutas más solicitadas.
- Tabla de registros paginada. Al pulsar un Request ID se abre la correlación con todos los registros de esa petición en cada servicio.
- Filtros: rango (15 min, 1 h, 6 h, 24 h, 7 días o personalizado), servicio, nivel, tipo, evento, Request ID y texto. Se puede actualizar cada 15 s.

El rango máximo es de 14 días, la retención de los logs.

| Ruta | Parámetros |
|---|---|
| `GET /api/logs/resumen` | `desde`, `hasta` (ISO 8601; por defecto, últimas 24 h), `servicio`, `nivel`, `tipo`, `evento`, `requestId`, `q` |
| `GET /api/logs` | Los mismos, más `pagina` (≥ 1) y `limite` (1–200, por defecto 50). Más recientes primero. |

**Límites.** Los indicadores salen únicamente de lo que los servicios registran. No hay métricas de CPU o memoria ni trazas distribuidas completas. Un registro aparece en el panel unos segundos después de escribirse, según el intervalo de ingesta.

Cómo consultar los logs desde PowerShell, Docker Desktop o MongoDB Compass: [Pruebas manuales · Consola de logs](PRUEBAS_MANUALES.md#29-consola-de-logs-y-logs-desde-powershell).
