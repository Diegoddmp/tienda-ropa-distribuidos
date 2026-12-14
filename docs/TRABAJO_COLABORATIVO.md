# Trabajo colaborativo

Cada equipo puede arrancar su propia base de desarrollo siguiendo el README. El volumen predeterminado recibe el esquema y las categorías iniciales del repositorio. Para probar altas y compras, usa datos ficticios en ese volumen o la suite con el pool en memoria. Las credenciales pertenecen al `.env` local de cada equipo.

## Responsabilidades y archivos de partida

| Componente | Responsabilidad actual | Archivos |
|---|---|---|
| Auth | Expone salud y disponibilidad. Es el punto de entrada futuro de las rutas de identidad. | `services/auth/server.js`, `services/auth/routes/auth.routes.js`, `services/auth/config/db.js` |
| Catalog | Gestiona productos, categorías y variantes. Lee el stock e inicializa el de las variantes nuevas. | `services/catalog/routes/productos.routes.js`, `services/catalog/routes/categorias.routes.js`, `services/catalog/config/db.js` |
| Sales | Registra compras, ajustes, movimientos y cambios de estado. Emite eventos por Socket.IO. | `services/sales/routes/pedidos.routes.js`, `services/sales/routes/inventario.routes.js`, `services/sales/server.js`, `services/sales/sockets/pedidosSocket.js` |
| API Gateway | Publica las rutas, reenvía polling y WebSocket y agrega la disponibilidad de los servicios. | `services/api-gateway/server.js`, `compose.yaml` |

| Línea de trabajo | Archivos que conviene revisar al empezar |
|---|---|
| Seguridad | `services/auth/routes/auth.routes.js` y `services/auth/server.js` para identidad. `services/api-gateway/server.js` y los routers de Catalog y Sales para definir acceso. `services/sales/sockets/pedidosSocket.js` para delimitar suscripciones. `docs/AUTH_SERVICE.md` y `services/auth/migrations/` describen usuarios y roles. |
| Transacciones | `services/sales/routes/pedidos.routes.js` y `services/sales/routes/inventario.routes.js` para la compra, los bloqueos y el stock. `services/catalog/routes/productos.routes.js` para el alta atómica con variantes. `backend/test/realtime.test.cjs` cubre confirmación y reversión simuladas. |
| Errores | `services/api-gateway/server.js` para fallos del proxy. Los `server.js` y `config/db.js` de cada servicio para disponibilidad de PostgreSQL. Los routers de Catalog y Sales para validaciones y fallos de negocio. |
| Observabilidad | Los `server.js` del Gateway y de cada servicio como entradas HTTP. `services/sales/sockets/pedidosSocket.js` como entrada de conexiones en tiempo real. `compose.yaml` define los procesos y las comprobaciones de salud. |

## Dependencias del backend original

Los servicios de Compose se construyen desde `client/` y `services/`. El monolito queda como respaldo. La suite aún usa `backend/test/realtime.test.cjs` y `backend/test/support/memory-server.cjs`. El comando de demostración del servidor en memoria también conserva un modo legado. Las instrucciones opcionales de arranque local reutilizan `backend/.env` cuando existe.

Para una retirada posterior, traslada las dos pruebas y su soporte fuera de `backend/` y actualiza las referencias en `scripts/test-api-gateway.cjs` y la documentación. Se pueden valorar para retiro, tras revisar el uso legado, `backend/server.js`, `backend/routes/`, `backend/sockets/`, `backend/config/`, los manifiestos de npm y `backend/prueba-concurrencia.js`. La prueba manual de concurrencia envía compras por HTTP y debe apuntar a datos ficticios.

## Auditoría de dependencias

`npm audit` reportó seis dependencias afectadas en `client`: una crítica, dos altas y tres moderadas. Con `--omit=dev` quedaron dos altas en el árbol de dependencias del cliente. El mismo análisis de producción reportó cero avisos en Gateway, Auth, Catalog y Sales.

| Hallazgo | Alcance y corrección propuesta |
|---|---|
| Crítico · `cross-spawn@7.0.6` | Dependencia transitiva de ESLint usada en desarrollo, con avisos de inyección de comandos en Windows. Priorizar una resolución dirigida a `7.1.1` o superior que sea compatible con ESLint. Validar lint y pruebas en Windows. [Aviso crítico](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) · [Parche acumulado](https://github.com/advisories/GHSA-w3gc-668g-rf8f) |
| Altos · `engine.io-client@6.6.7` y `ws@8.21.3` | La cadena del cliente proviene de `socket.io-client`. Su transporte de Node.js usa `ws` y el empaquetado del navegador selecciona el transporte WebSocket nativo. El contenedor de Sales usa `ws@8.23.2`. Para el cliente, buscar una versión compatible de Socket.IO o Engine.IO que resuelva `ws` a `8.23.0` o superior y verificar polling, upgrade y reconexión. [Aviso de ws](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) |
| Moderados · `minimatch@10.2.6`, `@eslint/config-array` y `eslint` | Cadena de herramientas de desarrollo. Revisar una liberación de ESLint y su configuración con una versión compatible de `minimatch` que cubra ambos avisos. El aviso de `escape()` indica `11.0.8` como versión corregida. [Aviso de patrones](https://github.com/advisories/GHSA-g3hv-75wg-m249) · [Aviso de escape](https://github.com/advisories/GHSA-c859-jr93-m5j4) |

**Actualización (rama `dario`):** `npm audit fix` sin `--force` actualizó solo `client/package-lock.json` dentro de los rangos declarados (`cross-spawn@7.1.2`, `minimatch@11.0.13`, `ws@8.23.2`). `npm audit` reporta 0 vulnerabilidades en `client`, Gateway, Auth, Catalog, Sales y Observability; lint, build, pruebas y la prueba de punta a punta en Docker pasaron después del cambio.

La etapa anterior inspeccionó el árbol bloqueado. Las actualizaciones quedan para cambios dirigidos, con una auditoría nueva y pruebas al validar cada resolución.
