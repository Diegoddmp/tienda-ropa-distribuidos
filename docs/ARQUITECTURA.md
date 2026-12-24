# Arquitectura: dónde está cada cosa

La tienda es un sistema de **microservicios** con **persistencia políglota**: cada servicio es dueño de sus datos y elige la base que mejor se ajusta a ellos (relacional o NoSQL). Ningún servicio lee la base de otro; se comunican por HTTP interno.

```
                          navegador
                              │  :5173 (React)        :3000
                              ▼                         ▼
                         ┌──────────┐            ┌─────────────┐
                         │ frontend │ ─────────► │ api-gateway │  único punto de entrada
                         └──────────┘            └──────┬──────┘
             ┌──────────────────┬───────────────────────┼─────────────────────┐
             ▼                  ▼                       ▼                     ▼
        ┌─────────┐        ┌─────────┐  /internal  ┌─────────┐          ┌───────────────┐
        │  auth   │        │ catalog │ ◄─────────► │  sales  │          │ observability │
        └──┬───┬──┘        └──┬───┬──┘             └────┬────┘          └───────┬───────┘
           │   │              │   │                     │                       │
   PostgreSQL Redis   PostgreSQL Redis             PostgreSQL                MongoDB
    auth-db  auth-redis catalog-db catalog-redis    sales-db                  logs-db
```

## Bases de datos (una o más por servicio, nunca compartidas)

| Servicio | Base | Tipo | Qué guarda | Por qué ese tipo |
|---|---|---|---|---|
| Auth | `auth-db` | PostgreSQL (relacional) | usuarios, roles, direcciones, sesiones revocadas, auditoría | integridad referencial y unicidad de correo |
| Auth | `auth-redis` | Redis (clave-valor) | contador de intentos de login por IP y por cuenta | contadores con expiración automática, compartidos entre réplicas |
| Catalog | `catalog-db` | PostgreSQL | categorías, productos, variantes, altas de stock pendientes | relaciones y alta atómica producto + variantes |
| Catalog | `catalog-redis` | Redis | caché de lecturas públicas (lista y detalle de productos, categorías) | lecturas muy frecuentes; patrón *cache-aside* con TTL |
| Sales | `sales-db` | PostgreSQL | inventario, pedidos, detalle, pagos simulados, movimientos | transacciones ACID y bloqueos `FOR UPDATE` en la compra |
| Observability | `logs-db` | MongoDB (documentos) | logs JSON de todos los servicios | cada log es un documento con campos variables; índices por fecha, servicio y nivel; TTL de 14 días |

Cada base vive en una red Docker privada (`auth_data`, `auth_cache`, `catalog_data`, `catalog_cache`, `sales_data`, `logs_data`) que solo comparte con su servicio. Si Redis cae, Auth y Catalog siguen funcionando (memoria / PostgreSQL) y lo registran como `dependency_unavailable`.

Cómo conectarse a cada base (DBeaver, `redis-cli`, MongoDB Compass o `mongosh`) y qué consultar para probarla: [Conexiones y pruebas](CONEXIONES_Y_PRUEBAS.md#3-conectarse-a-las-bases).

## Estructura del repositorio

```
packages/shared/        @tienda/shared: código común a todos los servicios (una sola copia)
services/
  api-gateway/          enrutamiento hacia los servicios (proxy inverso)
  auth/                 identidad, login, JWT, Google
  catalog/              categorías, productos, variantes
  sales/                inventario, checkout, pedidos, pagos, Socket.IO
  observability/        ingesta y consulta de logs
client/                 frontend React organizado por funcionalidad
tests/, scripts/        pruebas de integración y utilidades
docs/                   documentación
```

### `packages/shared` (librería común)

Antes cada servicio tenía su propia copia de estos archivos en `lib/`. Ahora hay una sola:

| Carpeta | Contenido |
|---|---|
| `src/errors/` | `AppError` y el manejador uniforme de errores HTTP |
| `src/logging/` | logger Winston con rotación diaria, log HTTP (Morgan), etiquetas de ruta |
| `src/context/` | Request ID por petición (`X-Request-ID`) con AsyncLocalStorage |
| `src/security/` | verificación del JWT, middlewares `requerirAutenticacion` / `soloAdministrador`, verificación de sesión con Auth |
| `src/internal/` | `InternalHttpClient` para llamar a otro servicio y protección de rutas `/internal` |
| `src/database/` | pool de PostgreSQL, migraciones versionadas y `TransactionManager` (Unit of Work) |
| `src/http/` | rutas `/health` y `/health/ready`, arranque estándar del servicio |
| `src/validation/` | validación de identificadores |

## Estructura interna de cada servicio (misma en todos)

```
services/<servicio>/
  server.js            arranque: carga .env, valida configuración, migra la base y escucha
  src/
    app.js             construye Express (+ Socket.IO en Sales); acepta dependencias sustitutas para pruebas
    container.js       composition root: crea todas las clases y les inyecta sus dependencias
    config/            variables de entorno (env.js) y logger del servicio
    routes/            QUÉ URL atiende qué controlador y con qué permisos
    controllers/       capa HTTP: lee la petición, valida el formato, llama al servicio, arma la respuesta
    services/          casos de uso / reglas de negocio (no conocen Express ni SQL)
    domain/            reglas puras (validaciones, máquina de estados, dinero)
    repositories/      todo el acceso a datos (SQL, Redis o MongoDB)
    infrastructure/    adaptadores hacia afuera: otros servicios, Redis, MongoDB, Socket.IO, Google
  migrations/          SQL versionado de su base (servicios con PostgreSQL)
  test/                pruebas unitarias del servicio (Catalog, Observability)
```

Flujo de una petición: **route → controller → service → repository → base de datos**. Cada capa solo conoce a la siguiente.

### Para encontrar algo rápido

| Busco… | Está en |
|---|---|
| Qué rutas tiene un servicio | `services/<servicio>/src/routes/index.js` |
| Una regla de negocio | `services/<servicio>/src/services/` o `src/domain/` |
| Una consulta SQL | `services/<servicio>/src/repositories/` |
| Cómo se conecta un servicio con otro | `services/<servicio>/src/infrastructure/clients/` |
| Qué ruta pública va a qué servicio | `services/api-gateway/src/routing/serviceRegistry.js` |
| El checkout (pago + pedido + stock) | `services/sales/src/services/CheckoutService.js` |
| Estados permitidos de un pedido | `services/sales/src/domain/OrderStatus.js` |
| Tarjetas de prueba | `services/sales/src/domain/payment/SimulatedCardGateway.js` |
| Eventos en tiempo real | `services/sales/src/infrastructure/realtime/` |
| Límite de intentos de login | `services/auth/src/infrastructure/login-attempts/` |
| Firma del JWT | `services/auth/src/infrastructure/security/JwtTokenSigner.js` |
| Caché del catálogo | `services/catalog/src/repositories/cached/` y `src/infrastructure/cache/` |
| Ingesta de logs a MongoDB | `services/observability/src/infrastructure/ingest/LogIngestor.js` |
| Una pantalla del frontend | `client/src/features/<funcionalidad>/` |
| Las llamadas del frontend a la API | `client/src/features/<funcionalidad>/*Api.js` |

## Principios SOLID aplicados

| Principio | Dónde se ve |
|---|---|
| **S** Responsabilidad única | Cada capa tiene un solo motivo de cambio: un cambio de SQL toca solo `repositories/`; un cambio de formato JSON, solo `controllers/`. Antes una ruta de 300 líneas mezclaba HTTP, SQL, transacciones, logs y Socket.IO. |
| **O** Abierto/cerrado | Agregar un microservicio al Gateway es agregar una entrada en `serviceRegistry.js`. Cambiar la pasarela de pago es otra clase que implemente `PaymentGateway`, sin tocar el checkout. |
| **L** Sustitución de Liskov | `CachedProductRepository` se usa exactamente donde iría `ProductRepository`; `MongoLogStore` y `FileLogStore` son intercambiables; `MemoryLoginAttemptStore` y `RedisLoginAttemptStore` también. |
| **I** Segregación de interfaces | Los servicios reciben solo las dependencias que usan (por ejemplo, `PaymentService` no recibe el inventario). Los repositorios están separados por agregado (pedidos, pagos, inventario). |
| **D** Inversión de dependencias | Los servicios de negocio dependen de abstracciones inyectadas (`catalogClient`, `notifier`, `paymentGateway`, `cache`, `logStore`), nunca de `fetch`, `pg`, Redis o Socket.IO directamente. `container.js` decide las implementaciones. |

## Patrones de diseño

| Patrón | Dónde |
|---|---|
| **API Gateway** | `services/api-gateway` |
| **Database per Service** / persistencia políglota | `compose.yaml` |
| **Repository** | `src/repositories/` de cada servicio |
| **Unit of Work** | `packages/shared/src/database/TransactionManager.js` |
| **Dependency Injection / Composition Root** | `src/container.js` de cada servicio |
| **Factory** | `createSalesServer`, `createCatalogServer`, `createAuthServer`, `createObservabilityServer`, `createGateway`, `createLogger` |
| **Strategy** | `PaymentGateway` → `SimulatedCardGateway`; `LoginAttemptStore` (memoria/Redis); `CacheStore` (Redis/memoria/sin caché); `LogStore` (archivos/MongoDB) |
| **Decorator** | `Cached*Repository` (Catalog); `ResilientLoginAttemptStore` (Auth: si Redis falla, usa memoria) |
| **Cache-Aside** | caché del catálogo en Redis |
| **Adapter** | `CatalogClient`, `SalesClient`, `GoogleIdTokenVerifier`, `MongoConnection`, `InternalHttpClient` |
| **Proxy** | `services/api-gateway/src/proxy/createServiceProxy.js` |
| **Observer / Publisher** | `SocketNotifier` publica `order:new`, `order:status` e `inventory:update` |
| **Null Object** | `NullNotifier`, `NoCacheStore` |
| **State** (máquina de estados) | `services/sales/src/domain/OrderStatus.js` |
| **Template Method** | `startService` (validar → preparar → crear → escuchar) |
| **Chain of Responsibility** | middlewares de Express (Request ID → log → CORS → autenticación → rol → controlador) |
| **Outbox + compensación** | Catalog encola el stock inicial (`altas_inventario`) y lo sincroniza con Sales |
| **Idempotencia** | `Idempotency-Key` en el checkout (`CheckoutService`) |

## Comunicación entre servicios

| Origen → destino | Para qué | Cómo |
|---|---|---|
| Gateway → todos | peticiones del navegador | proxy HTTP y WebSocket |
| Sales → Catalog | nombre, talla, color y precio vigente de las variantes | `GET /internal/variantes` con `X-Internal-Token` |
| Catalog → Sales | stock para mostrar, stock inicial de variantes nuevas, aviso de cambios | `GET/POST /internal/inventario` |
| Catalog, Sales, Observability → Auth | confirmar que la sesión del JWT sigue vigente | `GET /api/auth/me` |
| Observability → logs de todos | panel de administración | lee los volúmenes de logs (solo lectura) y los ingiere en MongoDB |

Todas las llamadas propagan `X-Request-ID`, así que una compra se puede seguir en los logs de todos los servicios.

## Instalación local (sin Docker)

`@tienda/shared` se instala como dependencia local (`file:../../packages/shared`) y tiene sus propias dependencias:

```powershell
npm.cmd ci --prefix packages/shared
npm.cmd ci --prefix services/api-gateway
npm.cmd ci --prefix services/auth
npm.cmd ci --prefix services/catalog
npm.cmd ci --prefix services/sales
npm.cmd ci --prefix services/observability
npm.cmd ci --prefix client
```

Sin `REDIS_URL`, Auth y Catalog usan memoria; sin `MONGO_URL`, Observability lee los archivos de log directamente. Así el proyecto funciona en local sin levantar las bases NoSQL.

## Pruebas

```powershell
node --test tests/realtime.test.cjs client/test/orderTracking.test.js client/test/apiError.test.js client/test/tarjeta.test.js scripts/test-api-gateway.cjs scripts/test-catalog-errors.cjs scripts/test-logging.cjs scripts/test-auth.cjs scripts/test-pagos.cjs scripts/test-observabilidad.cjs
npm.cmd test --prefix services/catalog
npm.cmd test --prefix services/observability
```

Con `logs-db` levantado, la prueba de equivalencia archivos ↔ MongoDB se activa con `MONGO_TEST_URL=mongodb://logs_user:<clave>@127.0.0.1:27018/?authSource=admin` (requiere `compose.dbeaver.yaml`).
