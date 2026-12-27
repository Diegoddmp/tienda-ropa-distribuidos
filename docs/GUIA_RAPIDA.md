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

## 2. Usuarios

Las bases ya tienen el catálogo (62 productos con foto) y **las cuentas que creamos nosotros**:

| Cuenta              | Rol           | Cómo se creó                                                                  |
| ------------------- | ------------- | ----------------------------------------------------------------------------- |
| `admin@lunaria.com` | Administrador | Con `services/auth/scripts/crear-admin.cjs` (ver abajo)                        |
| Tus clientes        | Cliente       | Desde **Crear cuenta** en la tienda; el registro público siempre crea clientes |

Las contraseñas no están en este documento: las define cada uno y en la base solo queda su hash bcrypt. Para crear otro administrador, o cambiarle la contraseña a uno existente:

```powershell
docker compose exec -e ADMIN_CORREO=admin@lunaria.com -e ADMIN_PASSWORD=<nueva> -e ADMIN_NOMBRE=Administrador auth node scripts/crear-admin.cjs
```

> `scripts/cargar-datos-prueba.ps1` crea cuentas ficticias (`admin@tienda.test`, `ana@tienda.test`, `luis@tienda.test`) con pedidos de ejemplo. **No lo ejecutes en esta tienda**: mezclaría esas cuentas con las nuestras. Úsalo solo en un proyecto de prueba aparte.

### Direcciones

| Qué            | Dirección            | Quién entra                                                      |
| --------------- | --------------------- | ----------------------------------------------------------------- |
| Tienda          | http://localhost:5173 | Clientes y administrador                                     |
| API (Gateway)   | http://localhost:3000 | La usa la tienda; por ejemplo http://localhost:3000/api/productos |
| Consola de logs | http://localhost:5175 | Solo administradores (`admin@lunaria.com`)                      |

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

Para demostrarlo a mano (entrar a cada base y a cada Redis, ver cómo se llenan y apagarlas una por una) sigue [Pruebas manuales](PRUEBAS_MANUALES.md).

### Prueba funcional guiada (todos los servicios y sus caídas)

```powershell
powershell -ExecutionPolicy Bypass -File scripts/prueba-funcional.ps1
```

El script va por pasos numerados. En cada uno te dice qué se prueba y qué hacer en el navegador; cuando presionas Enter, comprueba en las bases y en la API que pasó lo correcto y lo marca como `OK` o `FALLO`. Usa dos ventanas: **A** normal para el cliente y **B** de incógnito para el administrador.

| Etapa | Qué se prueba |
| ----- | ------------- |
| 1 | Los 15 contenedores, el Gateway, las bases, los Redis y la suscripción de Realtime al bus (automática) |
| 2 | Registro de clientes, login del admin, contraseñas con bcrypt y bloqueo por intentos en `auth-redis` |
| 3 | Productos, fotos, caché en `catalog-redis` y que `catalog-db` y `sales-db` tengan las mismas variantes |
| 4 | Pago rechazado (sin pedido ni descuento) y pago aprobado (pedido, pago, stock y aviso en vivo al admin) |
| 5 | Preparar, enviar con repartidor, mensajes escritos por ustedes (chat flotante tipo WhatsApp) y entrega, todo en tiempo real |
| 6 | Cancelación: reembolso simulado y devolución del stock una sola vez |
| 7 | Logs: resumen, compras aprobadas y un mismo request ID en Gateway, Sales y Catalog |
| 8 | Caídas de `sales`, `catalog`, `auth`, `realtime`, `observability`, `api-gateway` y `frontend` |
| 9 | Caídas de `sales-db`, `catalog-db`, `auth-db`, `logs-db`, `catalog-redis`, `auth-redis` y `event-bus` |

En las etapas 8 y 9 apaga un contenedor a la vez, comprueba que el resto siga funcionando, te pide probarlo en el navegador y lo vuelve a encender, aunque cortes el script con Ctrl+C.

```powershell
powershell -ExecutionPolicy Bypass -File scripts/prueba-funcional.ps1 -Desde 4            # seguir desde la etapa 4
powershell -ExecutionPolicy Bypass -File scripts/prueba-funcional.ps1 -Desde 8 -Hasta 9   # solo las caídas
powershell -ExecutionPolicy Bypass -File scripts/prueba-funcional.ps1 -SinPausas          # solo lo automático
```

Pide la contraseña del administrador una vez y no la guarda. El resultado queda en `logs/prueba-funcional-<fecha>.txt`.

### Otras pruebas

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

### Horario de entregas

La tienda vende las 24 horas y el aviso al administrador llega siempre al instante. Al pagar, el cliente elige entre dos formas de envío, las dos gratis:

| Forma de envío | Cuándo se puede elegir | Cuándo llega |
| --- | --- | --- |
| **Envío normal** (viene marcado) | Siempre | La siguiente jornada, desde las 08:00. Si compra el sábado o el domingo, el lunes |
| **Servicio exprés** (se activa con un clic) | Lunes a sábado, de 09:00 a 15:00. Fuera de esa hora aparece apagado | Hoy, en menos de 1 hora: 10 min de preparación más el camino más corto por calles. Solo si la casa queda a menos de 1 hora (si no, aparece «Muy lejos») |

- Si alguien marcó exprés a las 14:59 y paga a las 15:01, el servidor rechaza la compra antes de cobrar y le pide elegir envío normal. No le cambia el día a escondidas.
- Los repartidores trabajan de lunes a sábado, de 08:00 a 16:00. Fuera de esa hora, el botón **Enviar** se desactiva y el servidor también lo niega (409). Los pedidos se pueden preparar a cualquier hora.
- El camino del repartidor se calcula con **Dijkstra** sobre las **calles reales de Quito** (OpenStreetMap, con sentidos únicos; avenidas a 20 km/h, calles de barrio a 12) y el orden de las casas es el **óptimo** entre todas las combinaciones. En **Repartos**, al marcar pedidos se ve la ruta antes de enviarla; también se pueden sumar pedidos a un repartidor que ya salió. Cada cliente ve la ruta completa del repartidor y sus paradas (las de otros, sin datos personales), y se actualiza en vivo. Detalle en [Pruebas manuales](PRUEBAS_MANUALES.md#44-envío-normal-exprés-y-dirección-exacta).
- Solo se entrega dentro de la ciudad: hasta 15 km en línea recta desde la tienda (de Quitumbe a Carcelén). Al sur lejano, como Chillogallo, llega con envío normal.
- **Dirección exacta:** el cliente escribe su dirección y toca **Buscar esta dirección en el mapa**. Elige su lugar en la lista y el mapa se acerca para que ajuste el pin a su casa. Debajo del mapa se ve la calle y el barrio del **punto marcado**. Si toca el mapa sin haber escrito nada, la dirección se completa sola. El buscador es Nominatim, de OpenStreetMap, el mismo proyecto que dibuja el mapa.
- La fecha la pone el servidor con la hora de Quito, nunca el navegador.
- En el mapa en vivo el repartidor va 5 veces más rápido que una moto real, para poder verlo llegar. `REPARTO_ACELERACION=1` en el `.env` lo pone en tiempo real.
- Para hacer la demo fuera de horario (de noche o en domingo), pon `ENTREGAS_SIN_HORARIO=true` en el `.env` y recrea `sales` con `docker compose up -d sales`. Así el exprés se puede pedir y el normal sale el mismo día. Quítalo al terminar.
- Para las pruebas quedan 2 repartidores activos: Carlos Vega y Daniela Ríos. Mateo y Lucía están desactivados; se reactivan desde **Repartidores** en el panel.

### Recorrido para la demo en la tienda

1. Abre la tienda en dos ventanas (una normal y otra de incógnito): en una entra con un cliente tuyo y en la otra como `admin@lunaria.com`.
2. Filtra el catálogo con **Mujer**, **Hombre** y **Niños**.
3. Con tu cliente compra un producto. Con la tarjeta `4242 4242 4242 4242` el pago se aprueba.
4. En la pestaña del administrador el pedido nuevo aparece al instante, sin recargar. El aviso viaja de `sales` al `event-bus`, de ahí a `realtime` y llega al navegador.
5. Abre la consola de logs en http://localhost:5175 y busca la compra.

## 9. Si algo falla

| Problema                            | Solución                                                                                                                                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| DBeaver dice «Connection refused» | Levantaste sin `compose.dbeaver.yaml`: repite el paso 1                                                                                                                                                    |
| «password authentication failed»  | Revisa la contraseña de `.env`, sin comillas ni espacios. Si la cambiaste después de crear la base, la vieja sigue vigente; solo `docker compose down -v` la reinicia, y eso **borra los datos** |
| «port is already allocated»       | Otro programa usa ese puerto, por ejemplo un PostgreSQL instalado en Windows. Ciérralo o revisa con `docker ps`                                                                                           |
| Los productos no se ven             | Revisa con `docker compose ps` que `catalog` y `catalog-db` estén `healthy`                                                                                                                                                                    |

Más detalle: [Conexiones y pruebas](CONEXIONES_Y_PRUEBAS.md) y [Arquitectura](ARQUITECTURA.md).
