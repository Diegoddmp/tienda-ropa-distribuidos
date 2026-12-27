# Arquitectura: cómo está hecho y cómo funciona todo

La tienda es un sistema de **microservicios** con **persistencia políglota**: cada servicio es dueño de sus datos y elige la base que mejor se ajusta a ellos (relacional o NoSQL). Ningún servicio lee la base de otro; se comunican por HTTP interno y por un bus de eventos.

Cómo levantarla: [README](../README.md#cómo-levantarlo). Cómo conectarse a las bases y probar todo: [Pruebas manuales](PRUEBAS_MANUALES.md).

## Índice

- [Cómo funciona por dentro](#cómo-funciona-por-dentro)
- [Diagrama de arquitectura](#diagrama-de-arquitectura)
- [Cada servicio, uno por uno](#cada-servicio-uno-por-uno)
- [Contenedor Realtime (WebSockets) y bus de eventos](#contenedor-realtime-websockets-y-bus-de-eventos)
- [Bases de datos](#bases-de-datos)
- [Modelo de datos de cada base](#modelo-de-datos-de-cada-base)
- [Estructura del repositorio](#estructura-del-repositorio)
- [Principios SOLID aplicados](#principios-solid-aplicados)
- [Patrones de diseño](#patrones-de-diseño)
- [Comunicación entre servicios](#comunicación-entre-servicios)
- [Ejecutar en local sin Docker](#ejecutar-en-local-sin-docker)
- [Temas en documentos aparte](#temas-en-documentos-aparte)

## Cómo funciona por dentro

La tienda está dividida en servicios. Cada uno tiene **su propia base** y ninguno lee la base de otro: se hablan por HTTP o por el bus de eventos.

| Servicio | Qué hace | Guarda en |
| -------- | -------- | --------- |
| `frontend` (5173) | La tienda y el panel del administrador (React) | — (la bolsa vive en el navegador) |
| `admin-console` (5175) | Consola de logs, solo administradores | — |
| `api-gateway` (3000) | Única puerta de entrada: envía cada petición al servicio que corresponde según la ruta (`/api/auth` → Auth, `/api/productos` → Catalog, `/api/pedidos`, `/api/repartos`, `/api/mensajes` → Sales). Cada servicio valida el token de la sesión | — |
| `auth` | Cuentas, roles, inicio de sesión, Google | `auth-db` (PostgreSQL) y `auth-redis` (intentos fallidos) |
| `catalog` | Productos, fotos, tallas y colores | `catalog-db` (PostgreSQL) y `catalog-redis` (caché de 60 s) |
| `sales` | Stock, pagos simulados, pedidos, entregas, repartidores, rutas, avisos y mensajes | `sales-db` (PostgreSQL) |
| `realtime` | Entrega los eventos en vivo a cada navegador (Socket.IO) | — (escucha `event-bus`) |
| `event-bus` | Redis pub/sub: Sales publica, Realtime escucha | No guarda nada |
| `observability` | Lee los archivos de log de todos los servicios cada 5 s | `logs-db` (MongoDB) |

**Una compra, de principio a fin:**

1. **Pago.** El navegador envía la bolsa, la dirección y la tarjeta al Gateway → Sales. Sales pregunta precios y tallas a Catalog, calcula el envío y, en **una sola transacción** de `sales-db`, guarda el pago, el pedido, el detalle, la entrega y descuenta el stock. Si algo falla, no se guarda nada ni se cobra.
2. **Aviso en vivo.** Después de guardar, Sales publica el evento en `event-bus`. Realtime lo recibe y lo envía solo a quien corresponde: al cliente (sala `usuario:<id>`) o a los administradores (sala `admins`). Por eso la campana suena sin recargar.
3. **Preparar.** El administrador marca el pedido como preparado (`pendiente` → `preparando`). Cada cambio queda en `historial_estado_pedido`.
4. **Enviar con un repartidor.** Sales calcula el orden de entrega con **Dijkstra** sobre las **calles reales de Quito** (OpenStreetMap: 196 000 esquinas, sentidos únicos y velocidades por tipo de vía, máximo 20 km/h) y prueba todas las combinaciones de paradas para elegir la que menos tarda, regreso incluido. Crea el `viaje`, guarda el orden de cada parada y pasa los pedidos a «en camino».
5. **Seguimiento.** No hay GPS: con la ruta y la hora de salida, Sales calcula dónde va la moto, y todos los navegadores ven lo mismo. Cada cliente recibe el viaje completo (camino, paradas en orden y regreso) con su casa marcada; las otras paradas van sin nombre ni dirección.
6. **Sumar pedidos.** Si el repartidor ya salió y tiene lugar (hasta 8 paradas), un pedido nuevo se suma a su viaje: mantiene la parada a la que ya va y reordena el resto. Sales avisa a todos los clientes del viaje y sus mapas se actualizan solos.
7. **Entregar.** El cliente confirma «Ya lo recibí» (o se confirma solo si no lo hace). El repartidor sigue a la siguiente parada desde donde está; después de la última vuelve a la tienda y queda disponible.
8. **Mensajes.** Cada cliente tiene una sola conversación con la tienda, abierta las 24 horas. Se guarda en la tabla `mensajes` de `sales-db` y llega en vivo por el mismo camino (Sales → `event-bus` → Realtime → navegador).
9. **Logs.** Cada servicio escribe sus logs en archivos; Observability los copia a MongoDB y la consola de administración los muestra. Un mismo Request ID sigue a una petición por todos los servicios.

**Si algo se cae:** cada base es de un solo servicio, así que solo deja de funcionar lo que depende de ella. Los Redis no son imprescindibles: sin `catalog-redis` se lee de PostgreSQL, sin `auth-redis` los intentos se cuentan en memoria y sin `event-bus` los cambios aparecen al recargar. La tabla completa está en [Bases de datos](#bases-de-datos) y la forma de probarlo en [Pruebas manuales · Resumen](PRUEBAS_MANUALES.md#5-resumen).

## Diagrama de arquitectura

Cada caja es **un contenedor Docker** (15 en total). Los WebSockets tienen su propio contenedor, `realtime`; Sales no abre sockets: publica cada aviso en `event-bus` y Realtime lo entrega.

```
              CLIENTES (navegador)                                          ADMINISTRADOR (otra ventana)
          :5173 │              │ :3000  HTTP y WebSocket                                 │ :5175
                ▼              ▼                                                         ▼
       ┌──────────────┐ ┌──────────────┐                                         ┌───────────────┐
       │   frontend   │ │ api-gateway  │  NO publica /api/logs                   │ admin-console │
       │ React+nginx  │ │  Node :3000  │                                         │  React+nginx  │
       └──────────────┘ └──────┬───────┘                                         └───────┬───────┘
                               │ red internal                        red admin (privada) │
       ┌───────────────┬───────┴───────┬───────────────┐                  login y logs   │
       │ /api/auth     │ /api/productos│ /api/pedidos  │ /socket.io/                     │
       ▼               ▼               ▼               ▼                                 ▼
┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌─────────────┐                  ┌───────────────┐
│    auth     │ │   catalog   │ │    sales    │ │  realtime   │                  │ observability │
│   :3001     │ │   :3002     │ │   :3003     │ │   :3005     │                  │     :3004     │
│ login, JWT  │ │ productos   │ │ pedidos,    │ │ Socket.IO   │                  │ ingesta y     │
│ Google      │ │ categorías  │ │ stock, pago │ │ WebSocket   │                  │ consulta logs │
└──┬───────┬──┘ └──┬───────┬──┘ └──┬───────┬──┘ └──────▲──────┘                  └───────┬───────┘
   │       │       │       │       │       │ publica   │ escucha                         │
   ▼       ▼       ▼       ▼       ▼       ▼           │                                 ▼
┌──────┐┌──────┐┌──────┐┌──────┐┌──────┐┌──────────────┴──┐                       ┌─────────────┐
│auth- ││auth- ││cata- ││cata- ││sales-││    event-bus    │                       │   logs-db   │
│db    ││redis ││log-db││log-  ││db    ││  Redis pub/sub  │                       │   MongoDB   │
│Postgr││Redis ││Postgr││redis ││Postgr││  (red events)   │                       │             │
│SQL 17││  8   ││SQL 17││Redis ││SQL 17││  no guarda nada │                       │             │
└──────┘└──────┘└──────┘└──────┘└──────┘└─────────────────┘                       └─────────────┘
 ╰──── cada base en su red privada: solo su servicio la ve ────╯
```

La consola de administración también llega a `auth` por la red `admin` para el login. Catalog, Sales, Realtime y Observability verifican la sesión con Auth (`GET /api/auth/me`). Catalog y Sales se llaman entre sí por `/internal` (stock y variantes).

Si tu visor muestra Mermaid (GitHub o la vista previa de VS Code con la extensión de Mermaid), este diagrama se ve como imagen.

```mermaid
flowchart LR
    cliente([Cliente])
    admin([Administrador])

    subgraph tienda["Tienda · puertos 5173 y 3000"]
        frontend["frontend<br/>React + nginx :5173"]
        gateway["api-gateway :3000<br/>sin /api/logs"]
    end

    subgraph consola["Consola de logs · puerto 5175"]
        console["admin-console<br/>React + nginx :5175"]
    end

    subgraph servicios["Microservicios · red internal"]
        auth["auth :3001<br/>login, JWT, Google"]
        catalog["catalog :3002<br/>productos y categorías"]
        sales["sales :3003<br/>stock, checkout, pedidos"]
        realtime["realtime :3005<br/>contenedor propio<br/>Socket.IO / WebSocket"]
        obs["observability :3004<br/>ingesta y consulta de logs"]
    end

    subgraph datos["Bases de datos · una red privada por base"]
        authdb[("auth-db<br/>PostgreSQL")]
        authredis[("auth-redis<br/>Redis")]
        catalogdb[("catalog-db<br/>PostgreSQL")]
        catalogredis[("catalog-redis<br/>Redis")]
        salesdb[("sales-db<br/>PostgreSQL")]
        logsdb[("logs-db<br/>MongoDB")]
        eventbus[("event-bus<br/>contenedor Redis pub/sub<br/>no guarda datos")]
    end

    cliente --> frontend
    cliente -->|API y Socket.IO| gateway
    admin --> console

    gateway --> auth
    gateway --> catalog
    gateway --> sales
    gateway -->|/socket.io/| realtime

    console -->|red admin: login| auth
    console -->|red admin: /api/logs| obs

    catalog <-->|/internal: stock y variantes| sales
    catalog -.->|verificar sesión| auth
    sales -.->|verificar sesión| auth
    obs -.->|verificar sesión| auth

    auth --> authdb
    auth --> authredis
    catalog --> catalogdb
    catalog --> catalogredis
    sales --> salesdb
    obs --> logsdb
    sales -->|publica eventos| eventbus
    eventbus -->|suscripción| realtime
    realtime -.->|verificar sesión| auth
    obs -.->|lee archivos de log<br/>solo lectura| servicios

    classDef tiempoReal fill:#fff3cd,stroke:#d39e00,stroke-width:2px,color:#000
    class realtime,eventbus tiempoReal
```

| Contenedor        | Puerto                       | Redes                                                                   | Habla con                                      |
| ----------------- | ---------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------- |
| `frontend`      | 5173 (publicado)             | `edge`                                                                | el navegador; el navegador llama al Gateway    |
| `api-gateway`   | 3000 (publicado)             | `edge`, `internal`                                                  | auth, catalog, sales, realtime                 |
| `admin-console` | 5175 (publicado)             | `admin_edge`, `admin`                                               | auth (login) y observability (logs)            |
| `auth`          | 3001                         | `internal`, `auth_data`, `auth_cache`, `auth_salida`, `admin` | auth-db, auth-redis, Google                    |
| `catalog`       | 3002                         | `internal`, `catalog_data`, `catalog_cache`                       | catalog-db, catalog-redis, sales, auth         |
| `sales`         | 3003                         | `internal`, `sales_data`, `events`                                | sales-db, catalog, auth, event-bus             |
| `realtime`      | 3005                         | `internal`, `events`                                                | event-bus, auth; los navegadores por WebSocket |
| `observability` | 3004                         | `internal`, `logs_data`, `admin`                                  | logs-db, auth; lee los volúmenes de logs      |
| 6 bases           | 5432 / 6379 / 27017 internos | una red privada cada una                                                | solo su servicio                               |
| `event-bus`     | 6379 interno                 | `events`                                                              | solo Sales (publica) y Realtime (escucha)      |

### Redes, puertos, imágenes y volúmenes

- Solo se publican tres puertos, y únicamente en `127.0.0.1`: `5173` (tienda), `3000` (API y Socket.IO) y `5175` (consola de logs).
- La red `edge` conecta frontend y Gateway con sus puertos publicados. Los destinos del Gateway usan `auth`, `catalog`, `sales` y `realtime` en la red privada `internal`. La red `admin_edge` publica la consola y la red privada `admin` la une solo con Auth y Observability.
- Cada base PostgreSQL escucha en `5432` solo dentro de su red (`auth_data`, `catalog_data`, `sales_data`), compartida únicamente con su servicio. Lo mismo ocurre con Redis (`auth_cache`, `catalog_cache`, y `events` para el bus de eventos) y MongoDB (`logs_data`). Auth es el único servicio en la red `auth_salida`, porque necesita Internet para descargar las llaves públicas de Google.
- `compose.dbeaver.yaml` publica las bases solo en este equipo (`5433`, `5434`, `5435` y `27018`) para revisarlas con DBeaver o Compass. Los Redis nunca tienen puerto hacia Windows.
- Los ocho Dockerfiles instalan dependencias con `npm ci`. Las imágenes de los servicios se construyen desde la raíz del repositorio porque incluyen la librería común `packages/shared`. Los servicios ejecutan Node.js 24. El frontend y la consola de administración se compilan con Node.js 24 y Nginx sirve sus archivos estáticos.
- Las bases usan los volúmenes `auth_db_data`, `catalog_db_data`, `sales_db_data` y `logs_db_data` (Redis no persiste: es contador, caché y bus de eventos). Cada servicio tiene además un volumen propio de logs en `/app/logs`. `docker compose stop` conserva contenedores y volúmenes.
- Las migraciones están en `services/<servicio>/migrations/`: cada servicio las aplica al arrancar y siembra los roles y las categorías iniciales.

## Cada servicio, uno por uno

### frontend (tienda y panel del administrador)

React y Vite, servido por nginx en `5173`. El navegador usa `http://localhost:3000` para la API y Socket.IO. La bolsa vive en el navegador (las tablas `carritos` de Sales no se usan). El catálogo se filtra por público con el menú **Mujer · Hombre · Niños** (`/?publico=mujer`, `/?publico=hombre`, `/?publico=ninos`). La tienda **no tiene nada de logs**: ni rutas, ni enlaces, ni código.

Al iniciar sesión, el administrador entra directo a su panel (`/admin`), que no muestra las páginas de la tienda. Cada tarea tiene su ventana en el menú lateral:

| Ventana | Qué se hace |
| --- | --- |
| **Resumen** | Pedidos por preparar, pedidos por enviar y prendas por terminarse |
| **Por preparar** | Compras pagadas con sus prendas, primero las urgentes (hoy); marcarlas como preparadas. Las compras llegan las 24 horas |
| **Repartos** | Elegir qué pedidos preparados salen hoy y con quién, solo dentro de la jornada (lunes a sábado, 08:00 a 16:00; los de la próxima jornada esperan su día); ver en vivo el camino completo de cada repartidor: paradas numeradas, qué entregó, qué le queda y su regreso |
| **Mensajes (botón flotante)** | Chat tipo WhatsApp con los clientes, las 24 horas: lista de chats, cambiar de cliente, empezar un chat nuevo, ✓/✓✓ de visto y los pedidos en curso del cliente |
| **Repartidores** | Agregar, editar y activar o desactivar empleados; ver sus entregas y tiempo promedio |
| **Todos los pedidos** | Historial, cancelar, marcar entregado, ver el mapa y escribir al cliente |
| **Stock** | Agregar, editar, actualizar existencias y eliminar tallas y colores |
| **Productos** | Crear, editar y eliminar prendas, con precio e imagen |
| **Categorías** | Crear, editar y eliminar categorías sin productos |
| **Usuarios y roles** | Crear cuentas, cambiar roles y activar o desactivar accesos |

Eliminar un producto o una variante lo retira de la venta y conserva su historial. Si un alta queda pendiente de sincronización, la fila lo indica y se actualiza cuando Sales la confirma. Para ver la tienda, cierra sesión o entra con una cuenta de cliente. Qué puede hacer cada rol: [Roles y permisos](SEGURIDAD.md#roles-y-permisos).

**Si se cae:** no se puede abrir la tienda; la API y las bases siguen funcionando.

### admin-console (consola de logs)

Aplicación aparte en `5175`, solo para administradores. Su propio nginx llega a Auth (login) y a Observability (`/api/logs`) por la red privada `admin`. Detalle en [Logs y observabilidad](LOGS_Y_OBSERVABILIDAD.md).

**Si se cae:** la tienda sigue igual; solo no se pueden consultar los logs.

### api-gateway (puerta de entrada)

Recibe todo lo de la tienda en `3000` y responde a `GET /`. Envía `/api/auth` y `/api/usuarios` a Auth (`3001`), `/api/productos` y `/api/categorias` a Catalog (`3002`), `/api/pedidos`, `/api/inventario`, `/api/pagos`, `/api/avisos`, `/api/mensajes` y `/api/repartos` a Sales (`3003`), y `/socket.io/` (polling y WebSocket) a Realtime (`3005`). La tabla está en `services/api-gateway/src/routing/serviceRegistry.js`. **No publica `/api/logs`** (responde `404`). Genera un `X-Request-ID` por petición y reemplaza el encabezado interno de IP.

**Salud.** `/health` comprueba cada proceso. La disponibilidad de Auth y Catalog consulta PostgreSQL y su Redis, la de Sales consulta PostgreSQL, la de Realtime el bus de eventos y la de Observability consulta MongoDB. El Gateway consulta `/health/ready` en Auth, Catalog y Sales, informa el estado de cada destino y devuelve `503` si alguno falla. Realtime no es obligatorio: sin tiempo real la tienda sigue vendiendo. Observability no pasa por el Gateway: si se detiene, la tienda sigue vendiendo y solo la consola de logs responde `502`. Ante un fallo de conexión al reenviar una petición, devuelve `502`, o `504` si agota la espera. El Gateway reenvía cada solicitud una sola vez.

**Si se cae:** la tienda abre pero no carga productos ni permite comprar; las bases no se afectan.

### auth (identidad)

Escucha por defecto en `127.0.0.1:3001` fuera de Docker. `AUTH_HOST` y `AUTH_PORT` configuran dónde escucha y `AUTH_ENV_FILE` permite indicar el archivo de variables de entorno de PostgreSQL. Las rutas están en `services/auth/src/routes/index.js` y `services/auth/src/controllers/AuthController.js`. Ofrece registro, inicio de sesión, Google, revocación de sesiones y gestión de usuarios (`/api/usuarios`); el contrato está en [Seguridad y transacciones](SEGURIDAD.md).

| Ruta | Respuesta |
|---|---|
| `GET /health` en Auth | `200` con `{"status":"ok"}` mientras el proceso responde. |
| `GET /health/ready` en Auth | Ejecuta `SELECT NOW()` en PostgreSQL y, si `REDIS_URL` está definida, `PING` en `auth-redis`. Devuelve `200` con `{"status":"ready"}` si ambas responden y `503` con el [formato uniforme de error](ERRORES_HTTP.md) si alguna falla. |
| `GET /api/auth/health` en el Gateway | Reenvía a Auth y conserva su respuesta de salud. Devuelve `502` si el proceso de Auth está detenido. |

- **`auth-db` (PostgreSQL 17, base `auth_db`)**: tablas `roles`, `usuarios`, `direcciones`, `sesiones_revocadas` (el `jti` de cada sesión cerrada y su expiración) y `auditoria_eventos`.
- **`auth-redis` (Redis 8)**: contadores de intentos de login con expiración de 60 s. No persiste nada más.

**Si se cae:** las consultas públicas (catálogo) siguen disponibles; iniciar sesión falla y las operaciones protegidas devuelven `503` si no se puede comprobar la sesión.

### catalog (productos)

Gestiona categorías, productos (con su público), variantes (talla y color) y fotos. Lee el stock en vivo de Sales e inicializa el de las variantes nuevas. Guarda las lecturas públicas en caché de Redis.

- Categorías ofrece CRUD en `/api/categorias`. Las variantes usan `/api/productos/:productoId/variantes`. Las lecturas son públicas y las escrituras requieren un administrador. Se bloquea el borrado de categorías en uso; las variantes se desactivan para conservar el historial.
- Catalog guarda cada alta de stock en su base junto al producto o variante (`altas_inventario`). Sales registra el stock con una operación idempotente. Si Sales no responde, Catalog devuelve `202` y el registro queda fuera de venta hasta sincronizarse (patrón outbox).
- La base no guarda la foto, solo su ruta (`productos.imagen_url`). Los archivos están en `imagenes/productos/<publico>/`, que el frontend sirve en `/img/...`, y sus licencias en `imagenes/productos/CREDITOS.md`.

**Si se cae:** no se ven productos; los pedidos, el login y los mensajes siguen funcionando. Si solo cae `catalog-db`, la lista se sigue viendo hasta 60 s desde la caché.

### sales (ventas)

Dueño del stock, del checkout con pago simulado, de los pedidos y su historial, de las entregas, repartidores y viajes, de los avisos y de los mensajes. Al cambiar el stock o un pedido publica el aviso en `event-bus`. **No tiene Socket.IO.**

- La única creación de pedidos es `POST /api/pagos/checkout` con JWT e `Idempotency-Key`. La ruta heredada `POST /api/pedidos` devuelve `405` a usuarios autenticados.
- Cómo funcionan avisos, preparación, repartos, rutas por calles, el mapa y los mensajes: ver [sales-db](#sales-db-postgresql--sales).

**Si se cae:** los productos se siguen viendo con un aviso de stock no disponible; pagar responde con error sin cobrar.

### realtime (WebSockets)

Mantiene las conexiones Socket.IO de los navegadores, escucha `event-bus` y entrega cada aviso solo a las salas que corresponden. Se puede escalar a varias réplicas. Detalle en [Contenedor Realtime](#contenedor-realtime-websockets-y-bus-de-eventos).

**Si se cae:** la tienda sigue vendiendo; solo deja de avisar en vivo (los cambios aparecen al recargar).

### observability (logs)

Lee en solo lectura los archivos de log de Gateway, Auth, Catalog, Sales y Realtime, los copia a MongoDB (`logs-db`) y responde las consultas de la consola. Detalle en [Logs y observabilidad](LOGS_Y_OBSERVABILIDAD.md).

**Si se cae:** la tienda sigue vendiendo y la consola responde `502`. Al volver, carga también los logs escritos mientras estaba apagado.

## Contenedor Realtime (WebSockets) y bus de eventos

Antes, Socket.IO vivía dentro de Sales. Ahora es un **servicio y contenedor aparte**:

| Contenedor | Imagen | Puerto | Redes | Qué hace |
|---|---|---|---|---|
| `realtime` | `tienda-ropa-realtime` (`services/realtime/Dockerfile`) | 3005 (interno) | `internal`, `events` | Mantiene las conexiones WebSocket de los navegadores y les envía los avisos |
| `event-bus` | `redis:8-alpine` | 6379 (interno) | `events` | Bus de mensajes pub/sub: Sales publica, Realtime escucha. No guarda datos |
| `sales` | `tienda-ropa-sales` | 3003 (interno) | `internal`, `sales_data`, `events` | Vende y, al cambiar el stock o un pedido, publica el aviso en el bus. **No tiene Socket.IO** |

`event-bus` (Redis pub/sub, servidor ↔ servidor) y WebSocket (Socket.IO, servidor ↔ navegador) son dos partes de la misma cadena: `Sales → event-bus → Realtime ══WebSocket══► navegador`.

```
   navegador 1      navegador 2      navegador 3        (Socket.IO por WebSocket)
        │                │                │
        └────────────────┼────────────────┘
                         ▼  /socket.io/
                ┌─────────────────┐
                │   api-gateway   │  reparte las conexiones
                └────────┬────────┘
              red internal│
            ┌────────────┴────────────┐
            ▼                         ▼
   ┌─────────────────┐       ┌─────────────────┐
   │   realtime #1   │       │   realtime #2   │   réplicas: docker compose up -d --scale realtime=2
   │  :3005 Socket.IO│       │  :3005 Socket.IO│   cada una entrega solo a SUS conexiones
   └────────▲────────┘       └────────▲────────┘
            │ SUBSCRIBE                │ SUBSCRIBE
            └────────────┬─────────────┘
               red events│ (privada)
                ┌────────┴────────┐
                │    event-bus    │  canal tienda:tiempo-real
                │  Redis pub/sub  │
                └────────▲────────┘
                         │ PUBLISH {evento, salas, datos}
                ┌────────┴────────┐       ┌──────────┐
                │      sales      │──────▶│ sales-db │
                │      :3003      │       │ Postgres │
                └─────────────────┘       └──────────┘
```

```mermaid
sequenceDiagram
    participant A as Navegador (admin)
    participant G as api-gateway
    participant S as sales
    participant B as event-bus (Redis)
    participant R as realtime
    participant C as Navegador (cliente)

    C->>G: conexión WebSocket /socket.io/
    G->>R: reenvía la conexión
    R->>R: valida el JWT y une el socket a sus salas
    A->>G: PATCH /api/inventario/variante/1031
    G->>S: reenvía la petición
    S->>S: UPDATE inventario (transacción)
    S->>B: PUBLISH tienda:tiempo-real {inventory:update}
    S-->>A: 200
    B-->>R: mensaje (lo reciben todas las réplicas)
    R-->>C: emit inventory:update
    C->>C: la tienda actualiza el stock sin recargar
```

Cómo comprobarlo en vivo:

```powershell
docker compose ps realtime event-bus                    # dos contenedores aparte, healthy
docker compose exec event-bus sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning PUBSUB NUMSUB tienda:tiempo-real'   # réplicas escuchando
docker compose exec event-bus sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning SUBSCRIBE tienda:tiempo-real'       # ver los avisos al cambiar un stock
docker compose up -d --scale realtime=2                 # dos réplicas; vuelve con --scale realtime=1
docker compose stop realtime                            # la tienda sigue vendiendo; solo deja de avisar en vivo
```

## Bases de datos

Una o más por servicio, nunca compartidas:

| Servicio          | Base              | Tipo                    | Qué guarda                                                                     | Por qué ese tipo                                                                                    | Si se cae |
| ----------------- | ----------------- | ----------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------- |
| Auth              | `auth-db`       | PostgreSQL (relacional) | usuarios, roles, direcciones, sesiones revocadas, auditoría                    | integridad referencial y unicidad de correo                                                          | El catálogo sigue; no se puede iniciar sesión ni usar rutas privadas |
| Auth              | `auth-redis`    | Redis (clave-valor)     | contador de intentos de login por IP y por cuenta                               | contadores con expiración automática, compartidos entre réplicas                                  | Nada visible: Auth cuenta los intentos en memoria |
| Catalog           | `catalog-db`    | PostgreSQL              | categorías, productos, variantes, altas de stock pendientes                    | relaciones y alta atómica producto + variantes                                                      | La lista en caché se ve 1 minuto; pedidos y login siguen |
| Catalog           | `catalog-redis` | Redis                   | caché de lecturas públicas (lista y detalle de productos, categorías)        | lecturas muy frecuentes; patrón *cache-aside* con TTL                                             | Nada: Catalog lee de PostgreSQL, un poco más lento |
| Sales             | `sales-db`      | PostgreSQL              | inventario, pedidos, detalle, pagos simulados, movimientos, entregas, viajes, repartidores, avisos, mensajes | transacciones ACID y bloqueos `FOR UPDATE` en la compra                                            | El catálogo se ve sin stock; no se puede comprar ni ver pedidos |
| Observability     | `logs-db`       | MongoDB (documentos)    | logs JSON de todos los servicios                                                | cada log es un documento con campos variables; índices por fecha, servicio y nivel; TTL de 14 días | La tienda sigue; no se consultan logs (se recuperan al volver) |
| Sales → Realtime | `event-bus`     | Redis (pub/sub)         | nada: solo transporta los eventos en tiempo real (canal `tienda:tiempo-real`) | publicar y suscribirse es inmediato; varias réplicas de Realtime reciben el mismo evento            | Se sigue vendiendo; los cambios aparecen al recargar |

Cada base vive en una red Docker privada (`auth_data`, `auth_cache`, `catalog_data`, `catalog_cache`, `sales_data`, `logs_data`) que solo comparte con su servicio. El bus de eventos usa la red `events`, que solo comparten Sales, Realtime y `event-bus`. Si Redis cae, Auth y Catalog siguen funcionando (memoria / PostgreSQL) y lo registran como `dependency_unavailable`. Ningún Redis guarda datos permanentes: eso está en PostgreSQL.

### ¿Por qué Catalog tiene dos bases?

- **`catalog-db` (PostgreSQL) es la fuente de verdad.** Ahí viven categorías, productos (con su público `hombre`, `mujer`, `ninos` o `unisex`), variantes y altas de stock pendientes. Toda escritura va aquí, dentro de una transacción.
- **`catalog-redis` (Redis) es solo una caché.** Guarda una copia en JSON de las lecturas públicas más pedidas (lista de productos, detalle, categorías) durante 60 s. Si se vacía o se cae, no se pierde nada: Catalog vuelve a leer de PostgreSQL y la rellena (*cache-aside*). Al editar un producto se borran sus claves.
- El **stock no se guarda en la caché**: es de Sales y siempre se consulta en vivo.

#### Contenedores de Catalog

```
                         red internal
  api-gateway ───────────────────────────▶ ┌───────────────────────────┐
                                           │  catalog  (contenedor)    │
                                           │  Node.js :3002            │
                                           │  CachedProductRepository  │──── stock en vivo ───▶ sales
                                           └──────┬─────────────┬──────┘
                       red catalog_data (privada) │             │ red catalog_cache (privada)
                                                  ▼             ▼
                              ┌──────────────────────┐   ┌──────────────────────┐
                              │ catalog-db           │   │ catalog-redis        │
                              │ PostgreSQL 17 :5432  │   │ Redis 8 :6379        │
                              │ FUENTE DE VERDAD     │   │ SOLO CACHÉ (60 s)    │
                              │ categorias           │   │ catalog:productos:*  │
                              │ productos (publico)  │   │ catalog:categorias:* │
                              │ variantes_producto   │   │ sin disco: si se     │
                              │ altas_inventario     │   │ borra, se rellena    │
                              │ volumen catalog_db_  │   │ desde PostgreSQL     │
                              │ data (persistente)   │   │                      │
                              └──────────────────────┘   └──────────────────────┘
```

```mermaid
flowchart LR
    gateway["api-gateway<br/>contenedor :3000"]
    sales["sales<br/>contenedor :3003"]

    subgraph cat["Servicio Catalog"]
        catalog["catalog<br/>contenedor Node.js :3002"]
        subgraph datos["red catalog_data · privada"]
            pg[("catalog-db<br/>PostgreSQL 17<br/>FUENTE DE VERDAD<br/>categorías, productos,<br/>variantes, altas_inventario")]
        end
        subgraph cache["red catalog_cache · privada"]
            redis[("catalog-redis<br/>Redis 8<br/>SOLO CACHÉ · TTL 60 s<br/>catalog:productos:*<br/>catalog:categorias:*")]
        end
    end

    gateway -->|GET /api/productos| catalog
    catalog -->|1 ¿está la copia?| redis
    catalog -->|2 si no está: SELECT| pg
    catalog -->|3 guarda la copia 60 s| redis
    catalog -->|escrituras: INSERT/UPDATE| pg
    catalog -.->|al editar: borra la copia| redis
    catalog -->|stock siempre en vivo| sales
```

#### Lectura y escritura paso a paso (cache-aside)

```mermaid
sequenceDiagram
    participant N as Navegador
    participant C as catalog
    participant R as catalog-redis (Redis)
    participant P as catalog-db (PostgreSQL)

    N->>C: GET /api/productos/1001
    C->>R: GET catalog:productos:detalle:1001
    R-->>C: (vacío)
    C->>P: SELECT ... FROM productos WHERE id = 1001
    P-->>C: producto
    C->>R: SET clave JSON EX 60
    C-->>N: producto (primera vez, desde PostgreSQL)

    N->>C: GET /api/productos/1001
    C->>R: GET catalog:productos:detalle:1001
    R-->>C: JSON guardado
    C-->>N: producto (desde Redis, PostgreSQL no se entera)

    N->>C: PUT /api/productos/1001 (administrador)
    C->>P: UPDATE productos ...
    C->>R: DEL claves del producto y de la lista
    C-->>N: 200 (la próxima lectura trae el dato nuevo)
```

#### Cómo demostrarlo en vivo

```powershell
powershell -ExecutionPolicy Bypass -File scripts/demo-cache.ps1               # pausa en cada paso, ideal para exponer
powershell -ExecutionPolicy Bypass -File scripts/demo-cache.ps1 -ProbarCaida  # además apaga Redis
```

El script cambia un precio **directo en PostgreSQL** (sin pasar por Catalog, así la caché no se entera) y muestra lo siguiente:

| Paso                                | PostgreSQL      | Redis                     | La tienda muestra | Qué demuestra                                          |
| ----------------------------------- | --------------- | ------------------------- | ----------------- | ------------------------------------------------------- |
| 1. `FLUSHDB`                      | 12.90           | vacío                    | –                | la caché se puede borrar sin perder nada               |
| 2. Primera lectura                  | 12.90           | se crea la clave (TTL 60) | 12.90 (~1–2 s)   | la primera lectura va a PostgreSQL y se guarda en Redis |
| 3. Segunda lectura                  | 12.90           | 12.90                     | 12.90 (~10 ms)    | la segunda lectura sale de Redis                        |
| 4. `UPDATE` directo en PostgreSQL | **22.90** | 12.90                     | **12.90**   | son dos almacenes distintos: la tienda lee la copia     |
| 5. Borrar la clave                  | 22.90           | se vuelve a crear         | **22.90**   | PostgreSQL es la fuente de verdad                       |
| 6. Apagar Redis (`-ProbarCaida`)  | 22.90           | apagado                   | 22.90             | sin caché la tienda sigue funcionando                  |

Al final deja el precio original y vacía la caché.

Cómo conectarse a cada base (DBeaver, `psql`, `redis-cli`, MongoDB Compass o `mongosh`) y qué consultar para probarla: [Pruebas manuales · Conectarse a las bases](CONEXIONES.md#3-conectarse-a-las-bases).

## Modelo de datos de cada base

Las tablas las crean las migraciones de `services/<servicio>/migrations/` al arrancar (y quedan anotadas en `schema_migrations`). Las relaciones entre bases distintas (por ejemplo `pedidos.usuario_id` → `usuarios.id`) no son llaves foráneas: cada base es independiente y la relación se mantiene por HTTP entre servicios. En los diagramas se marcan como comentario. El stock está en `sales_db.inventario` (no en Catalog): `inventario.variante_id` corresponde a `catalog_db.variantes_producto.id`.

### auth-db (PostgreSQL) · Auth

```mermaid
erDiagram
    roles ||--o{ usuarios : "rol_id"
    usuarios ||--o{ direcciones : "usuario_id"
    usuarios ||--o{ auditoria_eventos : "usuario_id"
    roles {
        smallint id PK
        varchar nombre UK
        text descripcion
    }
    usuarios {
        bigint id PK
        smallint rol_id FK
        varchar nombre
        varchar apellido
        varchar correo UK "único sin distinguir mayúsculas"
        text password_hash "bcrypt"
        varchar telefono
        boolean activo
        timestamptz creado_en
        timestamptz actualizado_en
    }
    direcciones {
        bigint id PK
        bigint usuario_id FK
        varchar ciudad
        text direccion
        boolean principal
    }
    auditoria_eventos {
        bigint id PK
        bigint usuario_id FK
        varchar accion
        varchar entidad
        jsonb detalles
    }
    sesiones_revocadas {
        uuid id PK "jti del JWT cerrado"
        timestamptz expira_en
    }
```

Restricciones de `roles` y `usuarios`:

| Tabla.columna | Tipo | Restricciones y valor predeterminado |
|---|---|---|
| `roles.id` | `smallint` | Clave primaria con secuencia. |
| `roles.nombre` | `varchar(40)` | Obligatorio y único. |
| `roles.descripcion` | `text` | Admite nulos. |
| `usuarios.id` | `bigint` | Clave primaria con secuencia. |
| `usuarios.rol_id` | `smallint` | Obligatorio. Referencia a `public.roles(id)`. |
| `usuarios.nombre` | `varchar(100)` | Obligatorio. |
| `usuarios.apellido` | `varchar(100)` | Obligatorio. Cadena vacía por defecto. |
| `usuarios.correo` | `varchar(180)` | Obligatorio. El índice único `uq_usuarios_correo_insensible` aplica `lower(correo)`. |
| `usuarios.password_hash` | `text` | Obligatorio. |
| `usuarios.telefono` | `varchar(25)` | Admite nulos. |
| `usuarios.activo` | `boolean` | Obligatorio. `true` por defecto. |
| `usuarios.creado_en`, `actualizado_en` | `timestamp with time zone` | Obligatorios. `now()` por defecto. |

### catalog-db (PostgreSQL) · Catalog

```mermaid
erDiagram
    categorias ||--o{ productos : "categoria_id"
    productos ||--o{ variantes_producto : "producto_id"
    productos ||--o{ altas_inventario : "producto_id"
    categorias {
        int id PK
        varchar nombre UK
        text descripcion
    }
    productos {
        int id PK
        int categoria_id FK
        varchar nombre
        numeric precio
        varchar imagen_url "/img/productos/<publico>/<archivo>"
        varchar publico "hombre, mujer, ninos o unisex"
        boolean activo
        boolean inventario_pendiente "stock aún no confirmado por Sales"
    }
    variantes_producto {
        int id PK "= inventario.variante_id en sales-db"
        int producto_id FK
        varchar talla "XS, S, M, L, XL, UNICA"
        varchar color
        varchar sku UK
        boolean activo
        boolean inventario_pendiente
    }
    altas_inventario {
        bigint id PK
        int producto_id FK
        bigint usuario_id "usuario de auth-db"
        jsonb variantes "stock inicial pendiente"
        timestamptz reintentar_en "outbox hacia Sales"
    }
```

### sales-db (PostgreSQL) · Sales

```mermaid
erDiagram
    pedidos ||--|{ detalle_pedido : "pedido_id"
    pedidos ||--o{ historial_estado_pedido : "pedido_id"
    pedidos ||--o{ pagos : "pedido_id"
    pedidos ||--o{ movimientos_inventario : "pedido_id"
    pedidos ||--o{ notificaciones : "pedido_id"
    pedidos ||--o| entregas : "pedido_id"
    viajes ||--o{ entregas : "viaje_id"
    repartidores ||--o{ viajes : "repartidor_id"
    carritos ||--o{ carrito_detalle : "carrito_id"
    inventario {
        int variante_id PK "variante de catalog-db"
        int producto_id
        int stock "nunca negativo"
    }
    pedidos {
        bigint id PK
        bigint usuario_id "usuario de auth-db"
        varchar nombre_cliente
        text direccion_entrega
        numeric total
        varchar estado "pendiente, preparando, enviado, entregado, cancelado"
        timestamptz fecha_pedido
    }
    detalle_pedido {
        bigint id PK
        bigint pedido_id FK
        int variante_id
        int cantidad
        numeric precio_unitario
        varchar nombre_producto "copia al comprar"
    }
    historial_estado_pedido {
        bigint id PK
        bigint pedido_id FK
        varchar estado_anterior
        varchar estado_nuevo
        bigint cambiado_por
    }
    movimientos_inventario {
        bigint id PK
        int variante_id
        bigint pedido_id FK
        varchar tipo "INGRESO, SALIDA, AJUSTE, DEVOLUCION"
        int cantidad_delta
        int stock_anterior
        int stock_nuevo
    }
    pagos {
        bigint id PK
        varchar referencia UK
        bigint pedido_id FK
        uuid clave_idempotencia
        numeric monto
        varchar marca
        char ultimos4 "nunca el número completo"
        varchar estado "aprobado, rechazado, reembolsado..."
    }
    entregas {
        bigint pedido_id PK
        double destino_lat
        double destino_lng
        varchar direccion
        varchar tipo_envio "hoy, manana"
        date fecha_entrega
        bigint viaje_id FK
        int orden "parada dentro del viaje"
    }
    viajes {
        bigint id PK
        int repartidor_id FK
        varchar estado "entregando, regresando, terminado"
        timestamptz salio_en
        timestamptz termino_en
    }
    repartidores {
        int id PK
        varchar nombre
        varchar vehiculo
        varchar placa UK
        boolean activo
    }
    carritos {
        bigint id PK
        bigint usuario_id UK
    }
    carrito_detalle {
        bigint id PK
        bigint carrito_id FK
        int variante_id
        int cantidad
    }
    notificaciones {
        bigint id PK
        bigint usuario_id
        bigint pedido_id FK
        bigint cliente_id "cliente del mensaje"
        text mensaje
        boolean leida
    }
    mensajes {
        bigint id PK
        bigint usuario_id "cliente de auth-db"
        varchar autor "cliente o tienda"
        varchar texto
        varchar nombre_cliente
        timestamptz creado_en
        timestamptz leido_en
    }
    eventos_outbox {
        bigint id PK
        varchar tipo
        jsonb payload
        boolean publicado
    }
```

`carritos`, `carrito_detalle` y `eventos_outbox` están en el esquema, pero la tienda actual no las usa: el carrito vive en el navegador.

**Avisos.** La campana del layout muestra a cada usuario sus avisos (estado, llegada y mensajes de sus pedidos) y al administrador, además, los de la tienda. Cada compra guarda en `notificaciones` (con `usuario_id` nulo) un aviso de compra y, si una prenda baja de 5 unidades o se agota, otro de stock, todo en la transacción del pago. Después del `COMMIT`, Sales publica `notice:new` en el bus y Realtime lo entrega solo a su destinatario (`usuario:<id>` o `admins`). La campana de la tienda los muestra al instante y consulta `GET /api/avisos` al entrar o reconectar, así no se pierde ninguno.

**Preparación y tareas periódicas.** Cada compra pagada llega a la ventana **Por preparar** del administrador, que alista las prendas y la marca como preparada (`pendiente` → `preparando`). `OrderAutomationService` (Sales) revisa cada 5 s las tareas del reparto: avisa las llegadas, confirma sola una entrega si el cliente no lo hace en `ENTREGA_CONFIRMAR_SEGUNDOS` y registra el regreso de los repartidores. Cada paso bloquea la fila y vuelve a comprobar su estado, por lo que no pisa otro cambio ni se repite con varias réplicas. Con `PEDIDOS_AUTOMATICOS=true` en `.env`, además marca los pedidos como preparados tras `PEDIDOS_PREPARAR_SEGUNDOS`.

**Envío y repartos.** Al pagar, el cliente busca su dirección (Nominatim), ajusta el pin, escribe teléfono y referencia y elige **Envío normal** (por defecto: el próximo día laborable desde las 08:00) o **Servicio exprés** (un clic; solo de lunes a sábado de 09:00 a 15:00 y si el camino más corto llega en 60 minutos o menos). La cobertura es de 15 km y la hora se calcula con `TIENDA_ZONA`. El administrador arma cada viaje en **Repartos** (`POST /api/repartos`): elige hasta 8 pedidos preparados cuya fecha ya llegó y un repartidor, solo de lunes a sábado de 08:00 a 16:00 (`ENTREGAS_SIN_HORARIO=true` quita los límites para demostraciones). `GET /api/repartos/plan` muestra antes la ruta más corta. En una transacción, `DispatchService` crea el `viajes`, ordena las paradas con el orden óptimo (Held-Karp sobre los tiempos de Dijkstra, regreso incluido), pasa los pedidos a `enviado` y avisa a cada cliente. Si el repartidor ya va entregando, los pedidos **se suman a su viaje**: se mantiene la parada a la que va, se reordena el resto y se avisa «Ruta actualizada» a los que esperaban. Al entregar una parada, el repartidor sigue con la siguiente desde donde está; después de la última vuelve a la tienda y queda disponible. El índice único `uq_viaje_activo` impide que alguien esté en dos viajes. El orden de bloqueo es siempre pedido → viaje. `viaje.camino` devuelve los tramos (tienda → paradas → tienda) como `hecho`, `actual` o `pendiente`.

**Rutas por calles reales.** `domain/delivery/calles.js` carga `services/sales/data/quito-calles.bin`, la red de calles de Quito sacada de OpenStreetMap (196 187 esquinas y 380 927 tramos, con sentidos únicos y redondeles; datos © colaboradores de OpenStreetMap, licencia ODbL). Cada tramo tiene una velocidad según el tipo de vía (avenidas principales 20 km/h, secundarias 18, terciarias 15, calles de barrio 12). Dijkstra busca el camino más rápido entre dos puntos (15–45 ms) y el resultado se guarda en caché. `scripts/generar-red-calles.cjs --descargar` regenera el archivo.

**Entrega en el mapa (simulada).** No hay GPS real: `domain/delivery/` calcula la posición del repartidor con la ruta y el tiempo transcurrido, así que todas las réplicas y navegadores ven lo mismo sin transmitir coordenadas; `REPARTO_ACELERACION` (5 por defecto) hace que la animación vaya más rápido que la realidad. La tabla `entregas` guarda destino, fecha, tipo de envío, repartidor, viaje, orden y recargo. Cambiar la dirección es gratis mientras el pedido está `pendiente`; después suma $1.00 + $0.50 por km, con tope de $5.00 por cambio. El recargo es **solo informativo**: no modifica `pedidos.total` ni el pago. En camino, la ruta nueva parte de donde va el repartidor. `GET /api/pedidos/:id/entrega` devuelve además `viaje`: todo el recorrido del repartidor (camino por calles, paradas en orden con su hora de llegada, tramo actual y regreso). El cliente ve su parada marcada y las demás sin nombre ni dirección. El mapa (Leaflet) descarga las imágenes de OpenStreetMap, por lo que necesita Internet. `TIENDA_LAT`, `TIENDA_LNG` y `TIENDA_DIRECCION` ubican el local físico.

**Mensajes.** La tabla `mensajes` guarda **una conversación por cliente** con la tienda (`usuario_id` = el cliente; `autor` = `cliente` o `tienda`), abierta las 24 horas y sin depender de un pedido; no hay respuestas automáticas. En la tienda y en el panel se abre desde un botón flotante tipo WhatsApp. El cliente usa `GET·POST /api/mensajes` y `PATCH /api/mensajes/leidos`; la administración (permiso `pedidos:despachar`) usa `GET /api/mensajes/conversaciones` y `GET·POST /api/mensajes/clientes/:id`. `leido_en` se ve como ✓✓. Cada mensaje del cliente crea un aviso para la administración (`mensaje_pedido`, o `emergencia` si dice urgente, accidente, robo…) y cada respuesta, uno para el cliente; `notificaciones.cliente_id` permite marcarlos leídos al abrir la conversación. Eventos `chat:message` y `chat:read`, solo para ese cliente y la sala `admins`. La migración `008` pasó los antiguos chats por pedido a esta tabla.

### auth-redis, catalog-redis y event-bus (Redis)

| Base              | Clave                                          | Valor                                           | Expira           |
| ----------------- | ---------------------------------------------- | ----------------------------------------------- | ---------------- |
| `auth-redis`    | `auth:login:ip:<ip>`                         | intentos de login desde esa IP (límite 30)     | 60 s             |
| `auth-redis`    | `auth:login:cuenta:<correo>`                 | intentos de login de esa cuenta (límite 8)     | 60 s             |
| `catalog-redis` | `catalog:productos:publicos`                 | JSON de la lista de productos (sin stock)       | 60 s o al editar |
| `catalog-redis` | `catalog:productos:detalle:<id>`             | JSON de un producto                             | 60 s o al editar |
| `catalog-redis` | `catalog:categorias:lista`                   | JSON de las categorías                         | 60 s o al editar |
| `event-bus`     | canal `tienda:tiempo-real` (no es una clave) | `{ evento, salas, datos, origen, emitidoEn }` | no se guarda     |

En una frase: `auth-redis` = seguridad; `catalog-redis` = velocidad; `event-bus` = tiempo real.

### logs-db (MongoDB) · base `observability`

| Colección         | Documento                                                                                                                             | Índices                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `logs`           | `{ timestamp, level, service, type, event, message, requestId, method, path, status, durationMs, …, _q }`, uno por registro de log | `timestamp` (TTL 14 días), `service`, `level`, `event`, `requestId` |
| `ingest_offsets` | `{ _id: "<servicio>/<archivo>", service, file, dia, offset, size, gz }`, hasta dónde se leyó cada archivo                         | `service` + `dia`                                                          |

## Estructura del repositorio

```
packages/shared/        @tienda/shared: código común a todos los servicios (una sola copia)
services/
  api-gateway/          enrutamiento hacia los servicios (proxy inverso)
  auth/                 identidad, login, JWT, Google
  catalog/              categorías, productos, variantes
  sales/                inventario, checkout, pedidos, pagos; publica eventos en el bus
  realtime/             Socket.IO: escucha el bus y entrega los eventos a los navegadores
  observability/        ingesta y consulta de logs
client/                 tienda (React) organizada por funcionalidad; no contiene nada de logs
admin-console/          consola de administración de logs (React + nginx), separada de la tienda
database/datos-prueba/  datos ficticios para pruebas (auth.sql, catalog.sql, sales.sql)
imagenes/productos/     fotos del catálogo por público y CREDITOS.md
tests/, scripts/        pruebas de integración y utilidades
docs/                   documentación (este archivo, PRUEBAS_MANUALES.md y la colección de Postman)
```

### `packages/shared` (librería común)

Antes cada servicio tenía su propia copia de estos archivos en `lib/`. Ahora hay una sola:

| Carpeta             | Contenido                                                                                                               |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `src/errors/`     | `AppError` y el manejador uniforme de errores HTTP                                                                    |
| `src/logging/`    | logger Winston con rotación diaria, log HTTP (Morgan), etiquetas de ruta                                               |
| `src/context/`    | Request ID por petición (`X-Request-ID`) con AsyncLocalStorage                                                       |
| `src/security/`   | verificación del JWT, roles y permisos, middlewares `requerirAutenticacion` / `conPermiso`, verificación de sesión con Auth |
| `src/internal/`   | `InternalHttpClient` para llamar a otro servicio y protección de rutas `/internal`                                 |
| `src/database/`   | pool de PostgreSQL, migraciones versionadas y `TransactionManager` (Unit of Work)                                     |
| `src/events/`     | `eventBus.js`: bus de eventos (Redis pub/sub o memoria)                                                                |
| `src/http/`       | rutas `/health` y `/health/ready`, arranque estándar del servicio                                                  |
| `src/validation/` | validación de identificadores                                                                                          |

### Estructura interna de cada servicio (misma en todos)

```
services/<servicio>/
  server.js            arranque: carga .env, valida configuración, migra la base y escucha
  src/
    app.js             construye Express (+ Socket.IO en Realtime); acepta dependencias sustitutas para pruebas
    container.js       composition root: crea todas las clases y les inyecta sus dependencias
    config/            variables de entorno (env.js) y logger del servicio
    routes/            QUÉ URL atiende qué controlador y con qué permisos
    controllers/       capa HTTP: lee la petición, valida el formato, llama al servicio, arma la respuesta
    services/          casos de uso / reglas de negocio (no conocen Express ni SQL)
    domain/            reglas puras (validaciones, máquina de estados, dinero)
    repositories/      todo el acceso a datos (SQL, Redis o MongoDB)
    infrastructure/    adaptadores hacia afuera: otros servicios, Redis, MongoDB, Socket.IO, Google
  migrations/          SQL versionado de su base (servicios con PostgreSQL)
  test/                pruebas unitarias del servicio (Catalog, Observability, Realtime)
```

Flujo de una petición: **route → controller → service → repository → base de datos**. Cada capa solo conoce a la siguiente.

### Para encontrar algo rápido

| Busco…                               | Está en                                                                                                                                 |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Qué rutas tiene un servicio          | `services/<servicio>/src/routes/index.js`                                                                                              |
| Una regla de negocio                  | `services/<servicio>/src/services/` o `src/domain/`                                                                                  |
| Una consulta SQL                      | `services/<servicio>/src/repositories/`                                                                                                |
| Cómo se conecta un servicio con otro | `services/<servicio>/src/infrastructure/clients/`                                                                                      |
| Qué ruta pública va a qué servicio | `services/api-gateway/src/routing/serviceRegistry.js`                                                                                  |
| El checkout (pago + pedido + stock)   | `services/sales/src/services/CheckoutService.js`                                                                                       |
| Estados permitidos de un pedido       | `services/sales/src/domain/OrderStatus.js`                                                                                             |
| Tarjetas de prueba                    | `services/sales/src/domain/payment/SimulatedCardGateway.js`                                                                            |
| Eventos en tiempo real                | publica: `services/sales/src/infrastructure/events/`; bus: `packages/shared/src/events/eventBus.js`; entrega: `services/realtime/` |
| Público (hombre, mujer, niños)      | `services/catalog/migrations/003_publico_y_tipos.sql`, `client/src/features/catalog/publicos.js`                                     |
| Fotos del catálogo y sus licencias   | `imagenes/productos/<publico>/`, `imagenes/productos/CREDITOS.md`                                                                    |
| Límite de intentos de login          | `services/auth/src/infrastructure/login-attempts/`                                                                                     |
| Firma del JWT                         | `services/auth/src/infrastructure/security/JwtTokenSigner.js`                                                                          |
| Caché del catálogo                  | `services/catalog/src/repositories/cached/` y `src/infrastructure/cache/`                                                            |
| Ingesta de logs a MongoDB             | `services/observability/src/infrastructure/ingest/LogIngestor.js`                                                                      |
| Una pantalla del frontend             | `client/src/features/<funcionalidad>/`                                                                                                 |
| Las llamadas del frontend a la API    | `client/src/features/<funcionalidad>/*Api.js`                                                                                          |

## Principios SOLID aplicados

| Principio                              | Dónde se ve                                                                                                                                                                                                                                            |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **S** Responsabilidad única     | Cada capa tiene un solo motivo de cambio: un cambio de SQL toca solo `repositories/`; un cambio de formato JSON, solo `controllers/`. Antes una ruta de 300 líneas mezclaba HTTP, SQL, transacciones, logs y Socket.IO.                            |
| **O** Abierto/cerrado            | Agregar un microservicio al Gateway es agregar una entrada en `serviceRegistry.js`. Cambiar la pasarela de pago es otra clase que implemente `PaymentGateway`, sin tocar el checkout.                                                               |
| **L** Sustitución de Liskov     | `CachedProductRepository` se usa exactamente donde iría `ProductRepository`; `MongoLogStore` y `FileLogStore` son intercambiables; `MemoryLoginAttemptStore` y `RedisLoginAttemptStore` también.                                          |
| **I** Segregación de interfaces | Los servicios reciben solo las dependencias que usan (por ejemplo, `PaymentService` no recibe el inventario). Los repositorios están separados por agregado (pedidos, pagos, inventario).                                                            |
| **D** Inversión de dependencias | Los servicios de negocio dependen de abstracciones inyectadas (`catalogClient`, `notifier`, `paymentGateway`, `cache`, `logStore`), nunca de `fetch`, `pg`, Redis o Socket.IO directamente. `container.js` decide las implementaciones. |

## Patrones de diseño

| Patrón                                                  | Dónde                                                                                                                                                                                          |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **API Gateway**                                    | `services/api-gateway`                                                                                                                                                                        |
| **Database per Service** / persistencia políglota | `compose.yaml`                                                                                                                                                                                |
| **Repository**                                     | `src/repositories/` de cada servicio                                                                                                                                                          |
| **Unit of Work**                                   | `packages/shared/src/database/TransactionManager.js`                                                                                                                                          |
| **Dependency Injection / Composition Root**        | `src/container.js` de cada servicio                                                                                                                                                           |
| **Factory**                                        | `createRealtimeServer`, `createSalesServer`, `createCatalogServer`, `createAuthServer`, `createObservabilityServer`, `createGateway`, `createLogger`                              |
| **Strategy**                                       | `EventBus` (Redis/memoria); `PaymentGateway` → `SimulatedCardGateway`; `LoginAttemptStore` (memoria/Redis); `CacheStore` (Redis/memoria/sin caché); `LogStore` (archivos/MongoDB) |
| **Decorator**                                      | `Cached*Repository` (Catalog); `ResilientLoginAttemptStore` (Auth: si Redis falla, usa memoria)                                                                                             |
| **Cache-Aside**                                    | caché del catálogo en Redis                                                                                                                                                                   |
| **Adapter**                                        | `CatalogClient`, `SalesClient`, `GoogleIdTokenVerifier`, `MongoConnection`, `InternalHttpClient`                                                                                      |
| **Proxy**                                          | `services/api-gateway/src/proxy/createServiceProxy.js`                                                                                                                                        |
| **Observer / Publisher**                           | `EventBusNotifier` (Sales) publica `order:new`, `order:status` e `inventory:update` en el bus; `EventRelay` (Realtime) se suscribe y los entrega                                      |
| **Null Object**                                    | `NullNotifier`, `NoCacheStore`                                                                                                                                                              |
| **State** (máquina de estados)                    | `services/sales/src/domain/OrderStatus.js`                                                                                                                                                    |
| **Template Method**                                | `startService` (validar → preparar → crear → escuchar)                                                                                                                                     |
| **Chain of Responsibility**                        | middlewares de Express (Request ID → log → CORS → autenticación → rol → controlador)                                                                                                      |
| **Outbox + compensación**                         | Catalog encola el stock inicial (`altas_inventario`) y lo sincroniza con Sales                                                                                                                |
| **Idempotencia**                                   | `Idempotency-Key` en el checkout (`CheckoutService`)                                                                                                                                        |

## Comunicación entre servicios

| Origen → destino                                 | Para qué                                                               | Cómo                                                                                                             |
| ------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Gateway → Auth, Catalog, Sales                   | peticiones de la tienda                                                 | proxy HTTP                                                                                                        |
| Gateway → Realtime                               | conexiones Socket.IO de los navegadores (`/socket.io/`)               | proxy WebSocket                                                                                                   |
| Sales → event-bus → Realtime                    | avisos de stock, pedidos, repartos y mensajes en tiempo real            | Redis pub/sub, canal `tienda:tiempo-real`; cada réplica de Realtime entrega solo a sus propias conexiones      |
| Consola de administración → Auth, Observability | login del administrador y consulta de logs                              | nginx de la consola por la red privada `admin` (solo `/api/auth/login`, `/me`, `/logout` y `/api/logs`) |
| Sales → Catalog                                  | nombre, talla, color y precio vigente de las variantes                  | `GET /internal/variantes` con `X-Internal-Token`                                                              |
| Catalog → Sales                                  | stock para mostrar, stock inicial de variantes nuevas, aviso de cambios | `GET/POST /internal/inventario`                                                                                 |
| Catalog, Sales, Realtime, Observability → Auth   | confirmar que la sesión del JWT sigue vigente                          | `GET /api/auth/me`                                                                                              |
| Observability → logs de todos                    | consola de administración                                              | lee los volúmenes de logs (solo lectura) y los ingiere en MongoDB                                                |

Todas las llamadas propagan `X-Request-ID`, así que una compra se puede seguir en los logs de todos los servicios.

## Ejecutar en local sin Docker

Usa Node.js 24, la versión utilizada en la verificación. Ejecuta los comandos desde la raíz del repositorio. `@tienda/shared` se instala como dependencia local (`file:../../packages/shared`) y tiene sus propias dependencias. Instala todo con los archivos de bloqueo:

```powershell
npm.cmd ci --prefix packages/shared
npm.cmd ci --prefix services/api-gateway
npm.cmd ci --prefix services/auth
npm.cmd ci --prefix services/catalog
npm.cmd ci --prefix services/sales
npm.cmd ci --prefix services/realtime
npm.cmd ci --prefix services/observability
npm.cmd ci --prefix client
npm.cmd ci --prefix admin-console
```

Auth, Catalog y Sales requieren PostgreSQL para quedar listos. Cada uno usa su propia base (`DB_NAME`, `DB_USER`, `DB_PASSWORD`) y crea sus tablas al arrancar. Catalog y Sales necesitan además el mismo `INTERNAL_TOKEN` (mínimo 32 caracteres), y `SALES_URL=http://127.0.0.1:3003` y `CATALOG_URL=http://127.0.0.1:3002` respectivamente. Para observabilidad local, arranca `services/observability` con `LOG_SOURCES` apuntando a las carpetas `logs/` de cada servicio. Sin `REDIS_URL` Auth y Catalog usan memoria, y sin `MONGO_URL` Observability lee los archivos directamente, así que en local no hace falta levantar Redis ni MongoDB. Docker Compose ya configura todo esto. Copia los respectivos `.env.example` a `.env` dentro de cada servicio y completa los valores locales. Configura `SESSION_AUTH_URL=http://127.0.0.1:3001` en Catalog, Sales y Observability para aplicar revocación también fuera de Docker.

**Terminal 1 · Auth Service**

```powershell
$env:AUTH_PORT = '3001'
$env:AUTH_HOST = '127.0.0.1'
npm.cmd start --prefix services/auth
```

**Terminal 2 · Catalog Service**

```powershell
$env:CATALOG_PORT = '3002'
npm.cmd start --prefix services/catalog
```

**Terminal 3 · Sales Service**

```powershell
$env:SALES_PORT = '3003'
npm.cmd start --prefix services/sales
```

**Terminal 4 · API Gateway**

```powershell
$env:GATEWAY_PORT = '3000'
$env:AUTH_URL = 'http://127.0.0.1:3001'
$env:CATALOG_URL = 'http://127.0.0.1:3002'
$env:SALES_URL = 'http://127.0.0.1:3003'
$env:REALTIME_URL = 'http://127.0.0.1:3005'
npm.cmd start --prefix services/api-gateway
```

**Terminal 4b · Realtime (WebSockets, opcional)**

```powershell
$env:REALTIME_PORT = '3005'
$env:EVENT_BUS_URL = 'redis://127.0.0.1:6379'   # el mismo valor también en Sales
npm.cmd start --prefix services/realtime
```

Sales publica los eventos en un Redis y Realtime los entrega. Sin `EVENT_BUS_URL` en ambos, la tienda funciona igual pero no recibe avisos en vivo (el stock se ve al recargar). Para tener un Redis local: `docker run --rm -p 6379:6379 redis:8-alpine`.

**Terminal 5 · Observability (opcional, para el panel de logs)**

```powershell
$env:OBSERVABILITY_PORT = '3004'
$s = (Resolve-Path services).Path
$env:LOG_ROOT = $s
$env:LOG_SOURCES = "api-gateway=$s\api-gateway\logs\api-gateway,auth=$s\auth\logs\auth,catalog=$s\catalog\logs\catalog,sales=$s\sales\logs\sales,realtime=$s\realtime\logs\realtime"
npm.cmd start --prefix services/observability
```

Para ver los logs, arranca también la consola de administración. En desarrollo, Vite reenvía `/api/auth` a Auth (`3001`) y `/api/logs` a Observability (`3004`), igual que su nginx en Docker:

```powershell
npm.cmd run dev --prefix admin-console
```

Abre `http://localhost:5175` e inicia sesión con una cuenta de administrador.

Auth, Catalog, Sales, Observability y el Gateway escuchan en `127.0.0.1` de forma predeterminada. `AUTH_HOST` permite cambiar la interfaz de escucha de Auth. Los puertos y destinos del ejemplo son los valores predeterminados.

**Terminal 6 · Frontend**

```powershell
npm.cmd run dev --prefix client -- --host localhost --port 5173 --strictPort
```

Abre `http://localhost:5173` en el navegador. El frontend sigue usando `http://localhost:3000` para la API y los eventos.

## Temas en documentos aparte

| Tema | Documento |
|---|---|
| Inicio de sesión, JWT, roles, permisos, matriz de permisos y transacciones | [Seguridad](SEGURIDAD.md) |
| Flujo del pago con tarjeta simulada y sus endpoints | [Pagos simulados](PAGOS_SIMULADOS.md) |
| Formato de los errores que devuelve cada servicio | [Errores HTTP](ERRORES_HTTP.md) |
| Logs de los servicios, MongoDB y consola de administración | [Logs y observabilidad](LOGS_Y_OBSERVABILIDAD.md) |
| Quién hace qué en el equipo | [Trabajo colaborativo](TRABAJO_COLABORATIVO.md) |
