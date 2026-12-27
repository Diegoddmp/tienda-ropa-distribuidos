# Arquitectura: dónde está cada cosa

La tienda es un sistema de **microservicios** con **persistencia políglota**: cada servicio es dueño de sus datos y elige la base que mejor se ajusta a ellos (relacional o NoSQL). Ningún servicio lee la base de otro; se comunican por HTTP interno.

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

## Diagrama de arquitectura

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

## Contenedor Realtime (WebSockets) y bus de eventos

Antes, Socket.IO vivía dentro de Sales. Ahora es un **servicio y contenedor aparte**:

| Contenedor | Imagen | Puerto | Redes | Qué hace |
|---|---|---|---|---|
| `realtime` | `tienda-ropa-realtime` (`services/realtime/Dockerfile`) | 3005 (interno) | `internal`, `events` | Mantiene las conexiones WebSocket de los navegadores y les envía los avisos |
| `event-bus` | `redis:8-alpine` | 6379 (interno) | `events` | Bus de mensajes pub/sub: Sales publica, Realtime escucha. No guarda datos |
| `sales` | `tienda-ropa-sales` | 3003 (interno) | `internal`, `sales_data`, `events` | Vende y, al cambiar el stock o un pedido, publica el aviso en el bus. **No tiene Socket.IO** |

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

## Bases de datos (una o más por servicio, nunca compartidas)

| Servicio          | Base              | Tipo                    | Qué guarda                                                                     | Por qué ese tipo                                                                                    |
| ----------------- | ----------------- | ----------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Auth              | `auth-db`       | PostgreSQL (relacional) | usuarios, roles, direcciones, sesiones revocadas, auditoría                    | integridad referencial y unicidad de correo                                                          |
| Auth              | `auth-redis`    | Redis (clave-valor)     | contador de intentos de login por IP y por cuenta                               | contadores con expiración automática, compartidos entre réplicas                                  |
| Catalog           | `catalog-db`    | PostgreSQL              | categorías, productos, variantes, altas de stock pendientes                    | relaciones y alta atómica producto + variantes                                                      |
| Catalog           | `catalog-redis` | Redis                   | caché de lecturas públicas (lista y detalle de productos, categorías)        | lecturas muy frecuentes; patrón *cache-aside* con TTL                                             |
| Sales             | `sales-db`      | PostgreSQL              | inventario, pedidos, detalle, pagos simulados, movimientos                      | transacciones ACID y bloqueos `FOR UPDATE` en la compra                                            |
| Observability     | `logs-db`       | MongoDB (documentos)    | logs JSON de todos los servicios                                                | cada log es un documento con campos variables; índices por fecha, servicio y nivel; TTL de 14 días |
| Sales → Realtime | `event-bus`     | Redis (pub/sub)         | nada: solo transporta los eventos en tiempo real (canal `tienda:tiempo-real`) | publicar y suscribirse es inmediato; varias réplicas de Realtime reciben el mismo evento            |

Cada base vive en una red Docker privada (`auth_data`, `auth_cache`, `catalog_data`, `catalog_cache`, `sales_data`, `logs_data`) que solo comparte con su servicio. El bus de eventos usa la red `events`, que solo comparten Sales, Realtime y `event-bus`. Si Redis cae, Auth y Catalog siguen funcionando (memoria / PostgreSQL) y lo registran como `dependency_unavailable`.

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

Cómo conectarse a cada base (DBeaver, `redis-cli`, MongoDB Compass o `mongosh`) y qué consultar para probarla: [Conexiones y pruebas](CONEXIONES_Y_PRUEBAS.md#3-conectarse-a-las-bases).

## Modelo de datos de cada base

Las tablas las crean las migraciones de `services/<servicio>/migrations/` al arrancar. Las relaciones entre bases distintas (por ejemplo `pedidos.usuario_id` → `usuarios.id`) no son llaves foráneas: cada base es independiente y la relación se mantiene por HTTP entre servicios. En los diagramas se marcan como comentario.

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
        text mensaje
        boolean leida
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

**Rutas por calles reales.** `domain/delivery/calles.js` carga `services/sales/data/quito-calles.bin`, la red de calles de Quito sacada de OpenStreetMap (196 187 esquinas y 380 927 tramos, con sentidos únicos y redondeles; datos © colaboradores de OpenStreetMap, licencia ODbL). Cada tramo tiene una velocidad según el tipo de vía (avenidas principales 20 km/h, calles de barrio 12). Dijkstra busca el camino más rápido entre dos puntos (15–45 ms) y el resultado se guarda en caché. `scripts/generar-red-calles.cjs --descargar` regenera el archivo.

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
tests/, scripts/        pruebas de integración y utilidades
docs/                   documentación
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
| `src/http/`       | rutas `/health` y `/health/ready`, arranque estándar del servicio                                                  |
| `src/validation/` | validación de identificadores                                                                                          |

## Estructura interna de cada servicio (misma en todos)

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
  test/                pruebas unitarias del servicio (Catalog, Observability)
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
| Sales → event-bus → Realtime                    | avisos de stock y pedidos en tiempo real                                | Redis pub/sub, canal `tienda:tiempo-real`; cada réplica de Realtime entrega solo a sus propias conexiones      |
| Consola de administración → Auth, Observability | login del administrador y consulta de logs                              | nginx de la consola por la red privada `admin` (solo `/api/auth/login`, `/me`, `/logout` y `/api/logs`) |
| Sales → Catalog                                  | nombre, talla, color y precio vigente de las variantes                  | `GET /internal/variantes` con `X-Internal-Token`                                                              |
| Catalog → Sales                                  | stock para mostrar, stock inicial de variantes nuevas, aviso de cambios | `GET/POST /internal/inventario`                                                                                 |
| Catalog, Sales, Realtime, Observability → Auth   | confirmar que la sesión del JWT sigue vigente                          | `GET /api/auth/me`                                                                                              |
| Observability → logs de todos                    | consola de administración                                              | lee los volúmenes de logs (solo lectura) y los ingiere en MongoDB                                                |

Todas las llamadas propagan `X-Request-ID`, así que una compra se puede seguir en los logs de todos los servicios.

## Instalación local (sin Docker)

`@tienda/shared` se instala como dependencia local (`file:../../packages/shared`) y tiene sus propias dependencias:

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

Sin `REDIS_URL`, Auth y Catalog usan memoria; sin `MONGO_URL`, Observability lee los archivos de log directamente. Así el proyecto funciona en local sin levantar las bases NoSQL.

## Pruebas

```powershell
node --test tests/realtime.test.cjs client/test/orderTracking.test.js client/test/apiError.test.js client/test/tarjeta.test.js scripts/test-api-gateway.cjs scripts/test-catalog-errors.cjs scripts/test-logging.cjs scripts/test-auth.cjs scripts/test-pagos.cjs scripts/test-observabilidad.cjs
npm.cmd test --prefix services/catalog
npm.cmd test --prefix services/observability
npm.cmd test --prefix services/realtime
npm.cmd test --prefix admin-console
```

Con `logs-db` levantado, la prueba de equivalencia archivos ↔ MongoDB se activa con `MONGO_TEST_URL=mongodb://logs_user:<clave>@127.0.0.1:27018/?authSource=admin` (requiere `compose.dbeaver.yaml`).
