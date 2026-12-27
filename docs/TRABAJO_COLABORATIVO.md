# Trabajo colaborativo

Quién se encarga de qué parte del proyecto y desde qué archivos empezar. Parte de la documentación de la tienda Lunaria: el índice de todos los documentos está en el [README](../README.md#documentación).

Cada equipo puede arrancar sus propias bases de desarrollo siguiendo el [README](../README.md). Cada servicio crea sus tablas y categorías iniciales con sus migraciones al arrancar. Para probar altas y compras, usa datos ficticios en ese volumen o la suite con el pool en memoria. Las credenciales pertenecen al `.env` local de cada equipo.

## Responsabilidades y archivos de partida

| Componente | Responsabilidad actual | Archivos |
|---|---|---|
| Auth | Registro, login, Google, sesiones y revocación. Limita los intentos de login con Redis. | `services/auth/src/routes/index.js` (rutas) y `services/auth/src/controllers/AuthController.js`, `services/auth/src/container.js` |
| Catalog | Gestiona productos, categorías y variantes. Lee el stock e inicializa el de las variantes nuevas. Guarda lecturas en caché de Redis. | `services/catalog/src/services/ProductAdminService.js`, `services/catalog/src/services/CategoryService.js`, `services/catalog/src/repositories/cached/`, `services/catalog/src/container.js` |
| Sales | Registra compras, ajustes, movimientos y cambios de estado. Publica los eventos en el bus. | `services/sales/src/services/OrderService.js`, `services/sales/src/services/InventoryService.js`, `services/sales/src/services/CheckoutService.js`, `services/sales/src/infrastructure/events/EventBusNotifier.js` |
| Realtime | Atiende los WebSockets (Socket.IO): escucha el bus de eventos y entrega cada evento a sus conexiones. Se puede escalar a varias réplicas. | `services/realtime/src/services/EventRelay.js`, `services/realtime/src/infrastructure/socketServer.js`, `packages/shared/src/events/eventBus.js` |
| Observability | Ingiere los logs de todos los servicios en MongoDB y los consulta para el panel de administración. | `services/observability/src/infrastructure/ingest/LogIngestor.js`, `services/observability/src/repositories/MongoLogStore.js`, `services/observability/src/container.js` |
| API Gateway | Publica las rutas, reenvía polling y WebSocket y agrega la disponibilidad de los servicios. | `services/api-gateway/src/routing/serviceRegistry.js`, `services/api-gateway/src/app.js`, `compose.yaml` |

| Línea de trabajo | Archivos que conviene revisar al empezar |
|---|---|
| Seguridad | `services/auth/src/routes/index.js` (rutas) y `services/auth/src/controllers/AuthController.js` para identidad. `packages/shared/src/security/` para la verificación del JWT. `services/catalog/src/routes/index.js` y `services/sales/src/routes/index.js` para definir acceso. `services/realtime/src/infrastructure/socketServer.js` para delimitar suscripciones. El [modelo de datos de auth-db](ARQUITECTURA.md#auth-db-postgresql--auth) y `services/auth/migrations/` describen usuarios y roles. |
| Transacciones | `services/sales/src/services/OrderService.js` y `services/sales/src/services/InventoryService.js` para la compra, los bloqueos y el stock. `services/catalog/src/services/ProductAdminService.js` para el alta atómica con variantes. `tests/realtime.test.cjs` cubre confirmación y reversión simuladas. |
| Errores | `services/api-gateway/src/proxy/createServiceProxy.js` para fallos del proxy. `packages/shared/src/errors/` para el formato común y `packages/shared/src/http/health.js` para la disponibilidad de las bases. Los servicios de `src/services/` de Catalog y Sales para validaciones y fallos de negocio. |
| Observabilidad | `packages/shared/src/logging/` para los logs HTTP y de eventos de todos los servicios. `services/realtime/src/infrastructure/socketServer.js` como entrada de conexiones en tiempo real. `compose.yaml` define los procesos y las comprobaciones de salud. |

## Retirada del monolito

Compose usa `client/` y `services/`. Las pruebas y el servidor de datos simulados viven en `tests/`. El contrato anterior y su historial quedan disponibles en Git. Los esquemas viven en las migraciones de cada servicio (`services/<servicio>/migrations/`) y `database/datos-prueba/` solo contiene datos ficticios para pruebas.

## Auditoría de dependencias

`npm audit` reportó seis dependencias afectadas en `client`: una crítica, dos altas y tres moderadas. Con `--omit=dev` quedaron dos altas en el árbol de dependencias del cliente. El mismo análisis de producción reportó cero avisos en Gateway, Auth, Catalog y Sales.

| Hallazgo | Alcance y corrección propuesta |
|---|---|
| Crítico · `cross-spawn@7.0.6` | Dependencia transitiva de ESLint usada en desarrollo, con avisos de inyección de comandos en Windows. Priorizar una resolución dirigida a `7.1.1` o superior que sea compatible con ESLint. Validar lint y pruebas en Windows. [Aviso crítico](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) · [Parche acumulado](https://github.com/advisories/GHSA-w3gc-668g-rf8f) |
| Altos · `engine.io-client@6.6.7` y `ws@8.21.3` | La cadena del cliente proviene de `socket.io-client`. Su transporte de Node.js usa `ws` y el empaquetado del navegador selecciona el transporte WebSocket nativo. El contenedor de Sales usaba `ws@8.23.2`. Para el cliente, buscar una versión compatible de Socket.IO o Engine.IO que resuelva `ws` a `8.23.0` o superior y verificar polling, upgrade y reconexión. [Aviso de ws](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) |
| Moderados · `minimatch@10.2.6`, `@eslint/config-array` y `eslint` | Cadena de herramientas de desarrollo. Revisar una liberación de ESLint y su configuración con una versión compatible de `minimatch` que cubra ambos avisos. El aviso de `escape()` indica `11.0.8` como versión corregida. [Aviso de patrones](https://github.com/advisories/GHSA-g3hv-75wg-m249) · [Aviso de escape](https://github.com/advisories/GHSA-c859-jr93-m5j4) |

**Actualización (rama `dario`):** `npm audit fix` sin `--force` actualizó solo `client/package-lock.json` dentro de los rangos declarados (`cross-spawn@7.1.2`, `minimatch@11.0.13`, `ws@8.23.2`). `npm audit` reporta 0 vulnerabilidades en `client`, Gateway, Auth, Catalog, Sales y Observability; lint, build, pruebas y la prueba de punta a punta en Docker pasaron después del cambio.

La etapa anterior inspeccionó el árbol bloqueado. Las actualizaciones quedan para cambios dirigidos, con una auditoría nueva y pruebas al validar cada resolución.
