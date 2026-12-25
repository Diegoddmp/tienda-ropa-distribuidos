# Guía rápida: ejecutar, probar y conectarse a las bases

Todos los comandos se ejecutan en PowerShell, desde la carpeta `tienda-ropa-distribuidos` y con Docker Desktop abierto.

## 1. Levantar la tienda

```powershell
docker compose -f compose.yaml -f compose.dbeaver.yaml up -d --build --wait
docker compose ps
```

- La primera vez tarda unos minutos, porque construye las imágenes.
- Debes ver **15 contenedores** con estado `healthy`.
- `compose.dbeaver.yaml` abre los puertos de las bases para DBeaver y Compass, solo en `127.0.0.1`. Sin ese archivo la tienda funciona igual, pero no podrás conectarte a las bases desde Windows.
- Para no tener que escribirlo cada vez, agrega `COMPOSE_FILE=compose.yaml;compose.dbeaver.yaml` a tu `.env`.

Para apagar todo:

```powershell
docker compose down        # los datos se conservan
docker compose down -v     # CUIDADO: borra también las bases
```

## 2. Cargar los datos de prueba (una vez)

```powershell
powershell -ExecutionPolicy Bypass -File scripts/cargar-datos-prueba.ps1
```

Crea los 62 productos (hombre, mujer, niños y unisex), los usuarios, los pedidos y los pagos de prueba.

### Cuentas para entrar a la tienda (ficticias)

| Correo                | Contraseña    | Rol           |
| --------------------- | -------------- | ------------- |
| `admin@tienda.test` | `Prueba123!` | Administrador |
| `ana@tienda.test`   | `Prueba123!` | Cliente       |
| `luis@tienda.test`  | `Prueba123!` | Cliente       |

### Direcciones

| Qué            | Dirección            | Quién entra                                                      |
| --------------- | --------------------- | ----------------------------------------------------------------- |
| Tienda          | http://localhost:5173 | Clientes y administrador                                     |
| API (Gateway)   | http://localhost:3000 | La usa la tienda; por ejemplo http://localhost:3000/api/productos |
| Consola de logs | http://localhost:5175 | Solo `admin@tienda.test`                                        |

## 3. Contraseñas de las bases

Están en el archivo `.env` y no se suben al repositorio. Para verlas:

```powershell
Select-String -Path .env -Pattern 'PASSWORD'
```

| Variable en `.env`       | Sirve para               |
| -------------------------- | ------------------------ |
| `AUTH_DB_PASSWORD`       | PostgreSQL de Auth       |
| `CATALOG_DB_PASSWORD`    | PostgreSQL de Catalog    |
| `SALES_DB_PASSWORD`      | PostgreSQL de Sales      |
| `LOGS_DB_PASSWORD`       | MongoDB de logs          |
| `AUTH_REDIS_PASSWORD`    | Redis de Auth            |
| `CATALOG_REDIS_PASSWORD` | Redis de Catalog         |
| `EVENT_BUS_PASSWORD`     | Redis del bus de eventos |

## 4. Los 15 contenedores

Cada servicio y cada base es un contenedor distinto. Por ejemplo, el «servicio Auth» son tres contenedores: `auth` (el programa Node.js), `auth-db` (PostgreSQL) y `auth-redis` (Redis).

**Puerto interno** es el que usan los contenedores entre sí. **Puerto en tu PC** es el que abres desde Windows, y solo existe con `compose.dbeaver.yaml` en el caso de las bases.

| Contenedor        | Imagen        | Es de             | Puerto interno | Puerto en tu PC | Qué hace o guarda                                 |
| ----------------- | ------------- | ----------------- | -------------- | --------------- | -------------------------------------------------- |
| `frontend`      | nginx + React | —                | 5173           | **5173**  | La tienda                                          |
| `admin-console` | nginx + React | —                | 5175           | **5175**  | Consola de logs (solo administradores)             |
| `api-gateway`   | Node.js       | —                | 3000           | **3000**  | Reparte cada petición al servicio que corresponde |
| `auth`          | Node.js       | —                | 3001           | —              | Registro, login, JWT, Google                       |
| `catalog`       | Node.js       | —                | 3002           | —              | Productos, categorías, variantes                  |
| `sales`         | Node.js       | —                | 3003           | —              | Stock, compras, pedidos, pagos                     |
| `realtime`      | Node.js       | —                | 3005           | —              | WebSockets (Socket.IO): avisos en vivo             |
| `observability` | Node.js       | —                | 3004           | —              | Junta los logs de todos y los consulta             |
| `auth-db`       | postgres:17   | auth              | 5432           | **5433**  | Usuarios, roles, direcciones, auditoría           |
| `auth-redis`    | redis:8       | auth              | 6379           | —              | Intentos de login (expiran en 60 s)                |
| `catalog-db`    | postgres:17   | catalog           | 5432           | **5434**  | Categorías, productos, variantes                  |
| `catalog-redis` | redis:8       | catalog           | 6379           | —              | Caché de productos (60 s)                         |
| `sales-db`      | postgres:17   | sales             | 5432           | **5435**  | Inventario, pedidos, pagos                         |
| `event-bus`     | redis:8       | sales → realtime | 6379           | —              | Nada: solo transporta los avisos (pub/sub)         |
| `logs-db`       | mongo:8       | observability     | 27017          | **27018** | Logs como documentos                               |

Las tres PostgreSQL usan el puerto interno 5432 porque cada una es un contenedor distinto con su propia IP dentro de Docker. En tu PC no pueden repetirse, por eso se publican como 5433, 5434 y 5435.

## 5. PostgreSQL en DBeaver (3 conexiones)

En DBeaver: **Nueva conexión → PostgreSQL**.

| Campo         | auth-db              | catalog-db              | sales-db              |
| ------------- | -------------------- | ----------------------- | --------------------- |
| Host          | `localhost`        | `localhost`           | `localhost`         |
| Puerto        | **5433**       | **5434**          | **5435**        |
| Base de datos | `auth_db`          | `catalog_db`          | `sales_db`          |
| Usuario       | `auth_user`        | `catalog_user`        | `sales_user`        |
| Contraseña   | `AUTH_DB_PASSWORD` | `CATALOG_DB_PASSWORD` | `SALES_DB_PASSWORD` |

Pulsa «Probar conexión». La primera vez DBeaver te ofrece descargar el driver: acepta. Las tablas están en el esquema `public`.

Consultas para probar:

```sql
-- catalog_db: productos por público
SELECT publico, COUNT(*) FROM productos GROUP BY publico;

-- sales_db: stock y pedidos
SELECT * FROM inventario ORDER BY variante_id;
SELECT id, nombre_cliente, total, estado FROM pedidos;

-- auth_db: usuarios y su rol
SELECT u.correo, r.nombre AS rol FROM usuarios u JOIN roles r ON r.id = u.rol_id;
```

## 6. MongoDB (logs) en MongoDB Compass

En Compass, **New connection**, pega esta línea cambiando `<LOGS_DB_PASSWORD>` por la de tu `.env`:

```
mongodb://logs_user:<LOGS_DB_PASSWORD>@localhost:27018/?authSource=admin
```

- Base de datos: `observability`.
- Colecciones: `logs` (un documento por cada línea de log) e `ingest_offsets` (hasta dónde se leyó cada archivo).
- Filtro de ejemplo en `logs`: `{ "service": "catalog", "level": "error" }`.

Desde la terminal, sin escribir la contraseña:

```powershell
docker compose exec logs-db sh -c 'mongosh -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin observability'
```

Dentro de mongosh: `db.logs.countDocuments()` y `db.logs.find().sort({timestamp:-1}).limit(5)`.

## 7. Redis (3 bases) desde la terminal

Los Redis no tienen puerto abierto hacia Windows, así que DBeaver no los abre. Se entra por la terminal, y el comando toma la contraseña del propio contenedor:

```powershell
docker compose exec catalog-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'
docker compose exec auth-redis    sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'
docker compose exec event-bus     sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'
```

Para salir, escribe `exit`.

| Redis             | Qué escribir dentro                                                                 | Qué verás                                                      |
| ----------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| `catalog-redis` | `KEYS catalog:*` y luego `TTL catalog:productos:publicos`                        | La caché de productos y los segundos que le quedan (máximo 60) |
| `auth-redis`    | Equivócate de contraseña en el login y luego `KEYS auth:login:*`                 | Los contadores de intentos fallidos                              |
| `event-bus`     | `SUBSCRIBE tienda:tiempo-real` y cambia un stock desde el panel de administración | El aviso en tiempo real pasando por el bus                       |

## 8. Pruebas para mostrar

```powershell
# Redis contra PostgreSQL (la caché de Catalog), con pausas para exponer
powershell -ExecutionPolicy Bypass -File scripts/demo-cache.ps1 -ProbarCaida

# WebSockets distribuidos: dos copias de realtime
docker compose up -d --scale realtime=2
docker compose up -d --scale realtime=1        # volver a una sola

# Comprobar que todas las bases responden
docker compose exec auth-db pg_isready
docker compose exec catalog-db pg_isready
docker compose exec sales-db pg_isready
docker compose exec event-bus sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning ping'
docker compose exec logs-db mongosh --quiet --eval 'db.adminCommand({ ping: 1 })'

# Pruebas automáticas (no necesitan Docker)
node --test tests/realtime.test.cjs client/test/*.test.js scripts/test-api-gateway.cjs scripts/test-catalog-errors.cjs scripts/test-logging.cjs scripts/test-auth.cjs scripts/test-pagos.cjs scripts/test-observabilidad.cjs
```

### Recorrido para la demo en la tienda

1. Abre la tienda en dos pestañas: en una entra como `ana@tienda.test` y en la otra como `admin@tienda.test`.
2. Filtra el catálogo con **Mujer**, **Hombre** y **Niños**.
3. Con Ana compra un producto. Con la tarjeta `4242 4242 4242 4242` el pago se aprueba.
4. En la pestaña del administrador el pedido nuevo aparece al instante, sin recargar. El aviso viaja de `sales` al `event-bus`, de ahí a `realtime` y llega al navegador.
5. Abre la consola de logs en http://localhost:5175 y busca la compra.

## 9. Si algo falla

| Problema                            | Solución                                                                                                                                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| DBeaver dice «Connection refused» | Levantaste sin `compose.dbeaver.yaml`: repite el paso 1                                                                                                                                                    |
| «password authentication failed»  | Revisa la contraseña de `.env`, sin comillas ni espacios. Si la cambiaste después de crear la base, la vieja sigue vigente; solo `docker compose down -v` la reinicia, y eso **borra los datos** |
| «port is already allocated»       | Otro programa usa ese puerto, por ejemplo un PostgreSQL instalado en Windows. Ciérralo o revisa con `docker ps`                                                                                           |
| Los productos no se ven             | Corre `scripts/cargar-datos-prueba.ps1`                                                                                                                                                                    |

Más detalle: [Conexiones y pruebas](CONEXIONES_Y_PRUEBAS.md) y [Arquitectura](ARQUITECTURA.md).
