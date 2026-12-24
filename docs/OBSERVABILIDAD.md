# Observabilidad (consola de administración de logs)

Los logs **no se ven dentro de la tienda**. Se consultan en la **consola de administración**, una aplicación separada que se abre en otra ventana: `http://localhost:5175`. Muestra indicadores calculados con los logs reales de Winston y Morgan de Gateway, Auth, Catalog y Sales. No usa Grafana, Loki, Prometheus ni datos inventados.

## Separación entre la tienda y la consola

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

## Cómo funciona

- El servicio `observability` (puerto interno 3004) monta en **solo lectura** los volúmenes de logs de los cuatro servicios (`/logs/<servicio>`). No escribe en ellos.
- **Ingesta a MongoDB.** Cada 5 s (`LOG_INGEST_INTERVAL_MS`) el `LogIngestor` lee lo nuevo de cada archivo JSON diario, incluidos los rotados y comprimidos (`.gz`), y lo guarda en la base `observability` de `logs-db` (MongoDB 8), colección `logs`, un documento por registro. En `ingest_offsets` anota hasta qué byte leyó cada archivo, así que un reinicio continúa donde quedó y no duplica registros.
- **Consultas.** Los filtros, la paginación y los indicadores se calculan en MongoDB con índices sobre `timestamp`, `service`, `level`, `event` y `requestId`. Un índice TTL borra los documentos con más de 14 días, la misma retención que los archivos.
- **Sin MongoDB.** Si `MONGO_URL` no está definida (por ejemplo, al arrancar el servicio fuera de Docker), Observability lee los archivos directamente con el mismo formato de respuesta. Ambas implementaciones cumplen el contrato `LogStore` (patrón Strategy) y una prueba comprueba que devuelven el mismo JSON.
- **Disponibilidad.** `/health/ready` de Observability hace `ping` a MongoDB y responde `503` si no contesta. El Gateway de la tienda no depende de Observability: si falla, la tienda sigue vendiendo y la consola responde `502` con el formato uniforme de error.
- Las rutas `GET /api/logs` y `GET /api/logs/resumen` se consultan **solo desde la consola** y **solo responden a administradores** (JWT con rol `administrador`; `401` sin token, `403` para clientes).
- Las solicitudes se cuentan solo en el Gateway de la tienda, para no contar dos veces la misma petición. Se excluyen `/health` y Socket.IO. Las consultas de la consola no entran en esos indicadores porque no pasan por el Gateway.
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

Desde PowerShell, contra la consola (no contra el Gateway de la tienda):

```powershell
$api = 'http://localhost:5175'
$login = Invoke-RestMethod "$api/api/auth/login" -Method Post -ContentType 'application/json' -Body (@{ correo = 'admin@tienda.test'; password = Read-Host 'Contraseña de administrador' } | ConvertTo-Json)
$h = @{ Authorization = "Bearer $($login.token)" }
Invoke-RestMethod "$api/api/logs/resumen" -Headers $h
Invoke-RestMethod "$api/api/logs?nivel=warn&limite=20" -Headers $h
```

Si `observability` no está disponible, la consola responde `502` en `/api/logs` y la tienda sigue funcionando. `http://localhost:3000/api/logs` siempre responde `404`: la API de la tienda no publica los logs.

## Límites

Los indicadores salen únicamente de lo que los servicios registran. No hay métricas de CPU o memoria ni trazas distribuidas completas. Un registro aparece en el panel unos segundos después de escribirse, según el intervalo de ingesta. La configuración de niveles y rotación está en la [guía de logs](LOGS.md).

## Revisar los datos en MongoDB

La conexión con MongoDB Compass o `mongosh` y consultas de ejemplo sobre `logs` e `ingest_offsets` están en [Conexiones y pruebas](CONEXIONES_Y_PRUEBAS.md#33-mongodb-logs-db).

## Pruebas

```powershell
node --test scripts/test-observabilidad.cjs
npm.cmd test --prefix services/observability
npm.cmd test --prefix admin-console
```

La segunda línea prueba la ingesta y las consultas con un MongoDB simulado. La prueba contra un MongoDB real se activa con `MONGO_TEST_URL` (ver [Conexiones y pruebas](CONEXIONES_Y_PRUEBAS.md#5-pruebas-automáticas)). La tercera comprueba que la consola solo acepta sesiones de administrador vigentes. `scripts/test-api-gateway.cjs` comprueba que el Gateway responde `404` en `/api/logs`, y `scripts/e2e-docker.mjs` recorre el login y las consultas en la consola real.
