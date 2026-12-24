# Observabilidad (vista de administración)

La página **Administración → Observabilidad** (`/admin/observabilidad`) muestra indicadores calculados con los logs reales de Winston y Morgan de Gateway, Auth, Catalog y Sales. No usa Grafana, Loki, Prometheus ni datos inventados.

## Cómo funciona

- El servicio `observability` (puerto interno 3004) monta en **solo lectura** los volúmenes de logs de los cuatro servicios (`/logs/<servicio>`). No escribe en ellos.
- **Ingesta a MongoDB.** Cada 5 s (`LOG_INGEST_INTERVAL_MS`) el `LogIngestor` lee lo nuevo de cada archivo JSON diario, incluidos los rotados y comprimidos (`.gz`), y lo guarda en la base `observability` de `logs-db` (MongoDB 8), colección `logs`, un documento por registro. En `ingest_offsets` anota hasta qué byte leyó cada archivo, así que un reinicio continúa donde quedó y no duplica registros.
- **Consultas.** Los filtros, la paginación y los indicadores se calculan en MongoDB con índices sobre `timestamp`, `service`, `level`, `event` y `requestId`. Un índice TTL borra los documentos con más de 14 días, la misma retención que los archivos.
- **Sin MongoDB.** Si `MONGO_URL` no está definida (por ejemplo, al arrancar el servicio fuera de Docker), Observability lee los archivos directamente con el mismo formato de respuesta. Ambas implementaciones cumplen el contrato `LogStore` (patrón Strategy) y una prueba comprueba que devuelven el mismo JSON.
- **Disponibilidad.** `/health/ready` de Observability hace `ping` a MongoDB y responde `503` si no contesta. Observability no es obligatorio para el `/health/ready` del Gateway: si falla, la tienda sigue vendiendo.
- Las rutas `GET /api/logs` y `GET /api/logs/resumen` pasan por el Gateway y **solo responden a administradores** (JWT con rol `administrador`; `401` sin token, `403` para clientes).
- Las solicitudes se cuentan solo en el Gateway, para no contar dos veces la misma petición. Se excluyen `/health` y Socket.IO.
- **Request ID**: el Gateway genera un `X-Request-ID` por petición y lo propaga a los servicios y a las llamadas internas (Sales → Catalog, Catalog → Sales). Cada línea de log lo incluye, de modo que una compra se puede seguir de punta a punta. La respuesta expone el encabezado al navegador.

## Qué muestra

- Indicadores: solicitudes, respuestas fallidas (4xx/5xx), errores, advertencias, latencia p95 y pagos simulados aprobados y rechazados.
- Solicitudes en el tiempo (exitosas y fallidas), errores y advertencias por intervalo, y tiempo de respuesta promedio.
- Registros por nivel y por servicio, eventos de negocio y seguridad, y rutas más solicitadas.
- Tabla de registros paginada. Al pulsar un Request ID se abre la correlación con todos los registros de esa petición en cada servicio.
- Filtros: rango (15 min, 1 h, 6 h, 24 h, 7 días o personalizado), servicio, nivel, tipo, evento, Request ID y texto. Se puede actualizar cada 15 s.

El rango máximo es de 14 días, la retención de los logs.

## API

| Ruta | Parámetros |
|---|---|
| `GET /api/logs/resumen` | `desde`, `hasta` (ISO 8601; por defecto, últimas 24 h), `servicio`, `nivel`, `tipo`, `evento`, `requestId`, `q` |
| `GET /api/logs` | Los mismos, más `pagina` (≥ 1) y `limite` (1–200, por defecto 50). Más recientes primero. |

```powershell
$api = 'http://localhost:3000'
$login = Invoke-RestMethod "$api/api/auth/login" -Method Post -ContentType 'application/json' -Body (@{ correo = 'admin@tienda.test'; password = Read-Host 'Contraseña de administrador' } | ConvertTo-Json)
$h = @{ Authorization = "Bearer $($login.token)" }
Invoke-RestMethod "$api/api/logs/resumen" -Headers $h
Invoke-RestMethod "$api/api/logs?nivel=warn&limite=20" -Headers $h
```

Si `observability` no está disponible, el Gateway responde `502`/`504` en `/api/logs` y el resto de la tienda sigue funcionando.

## Límites

Los indicadores salen únicamente de lo que los servicios registran. No hay métricas de CPU o memoria ni trazas distribuidas completas. Un registro aparece en el panel unos segundos después de escribirse, según el intervalo de ingesta. La configuración de niveles y rotación está en la [guía de logs](LOGS.md).

## Revisar los datos en MongoDB

La conexión con MongoDB Compass o `mongosh` y consultas de ejemplo sobre `logs` e `ingest_offsets` están en [Conexiones y pruebas](CONEXIONES_Y_PRUEBAS.md#33-mongodb-logs-db).

## Pruebas

```powershell
node --test scripts/test-observabilidad.cjs
npm.cmd test --prefix services/observability
```

La segunda línea prueba la ingesta y las consultas con un MongoDB simulado. La prueba contra un MongoDB real se activa con `MONGO_TEST_URL` (ver [Conexiones y pruebas](CONEXIONES_Y_PRUEBAS.md#5-pruebas-automáticas)).
