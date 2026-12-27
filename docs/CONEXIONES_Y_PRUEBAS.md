# Conexiones y pruebas

Guía práctica para levantar la tienda, conectarse a cada base (PostgreSQL, Redis y MongoDB) y probar cada funcionalidad. El mapa del código está en [Arquitectura](ARQUITECTURA.md). Todos los datos son ficticios. Los comandos son de PowerShell y se ejecutan desde la raíz del repositorio.

## 1. Levantar la tienda

```powershell
if (-not (Test-Path -LiteralPath '.env')) { Copy-Item -LiteralPath '.env.example' -Destination '.env' }
notepad.exe .env   # completa las contraseñas vacías (el comando para generarlas está dentro del archivo)

docker compose -f compose.yaml -f compose.dbeaver.yaml up -d --build --wait
docker compose ps
```

- `--build` es importante: sin él, Docker puede reutilizar imágenes viejas y las bases quedan sin tablas.
- Debes ver 15 contenedores `healthy`: frontend, admin-console, api-gateway, auth, catalog, sales, realtime, observability, las 3 bases PostgreSQL (auth-db, catalog-db, sales-db), los 3 Redis (auth-redis, catalog-redis y event-bus, el bus de eventos) y MongoDB (logs-db).
- Si `docker compose ps` no muestra los puertos `5433`, `5434`, `5435` y `27018`, la tienda se levantó sin `compose.dbeaver.yaml`: vuelve a ejecutar el primer comando, o agrega `COMPOSE_FILE=compose.yaml;compose.dbeaver.yaml` a tu `.env` para que `docker compose` lo incluya siempre.
- Tienda: http://localhost:5173 · API: http://localhost:3000 · Consola de logs (solo administradores, otra ventana): http://localhost:5175.
- Si el Gateway o el frontend no arrancan con «port is already allocated», otro proyecto usa los puertos 3000 o 5173. Revisa con `docker ps` y detén ese proyecto con `docker compose -p <nombre> stop`.

## 2. Cargar datos de prueba

Las bases nuevas solo traen roles y categorías. Para tener usuarios, productos, pedidos y pagos:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/cargar-datos-prueba.ps1
```

| Base | Archivo | Qué carga |
|---|---|---|
| `auth-db` | `database/datos-prueba/auth.sql` | 3 cuentas, 2 direcciones, 1 evento de auditoría |
| `catalog-db` | `database/datos-prueba/catalog.sql` | 62 productos con foto y sus variantes |
| `sales-db` | `database/datos-prueba/sales.sql` | Stock de las 12 variantes, 3 pedidos, 4 pagos simulados, movimientos e historial |

Se puede ejecutar varias veces sin duplicar datos. Los ids de prueba empiezan en 1001.

### Cuentas de prueba

| Correo | Rol | Clave |
|---|---|---|
| `admin@tienda.test` | Administrador | `Prueba123!` |
| `ana@tienda.test` | Cliente | `Prueba123!` |
| `luis@tienda.test` | Cliente | `Prueba123!` |

### Casos preparados en los datos

| Dato | Para probar |
|---|---|
| Camiseta básica talla L negro: 1 unidad | Comprar la última unidad |
| Jean slim talla L azul: 0 unidades | Producto agotado |
| Pedido 1001 de Ana: entregado, pago aprobado | Historial y seguimiento |
| Pedido 1002 de Luis: pendiente, pago aprobado | Cambiar estado o cancelar desde administración |
| Pedido 1003 de Ana: cancelado, pago reembolsado | Reembolso simulado |
| Pago SIM-PRUEBA-1004 de Luis: rechazado | Pago rechazado sin pedido |

### Imágenes de los productos

La base no guarda la foto, solo su ruta: la columna `productos.imagen_url` de `catalog-db`. Los archivos van en la carpeta `imagenes/` del repositorio, que el frontend sirve en `http://localhost:5173/img/...` sin reconstruir nada. Las fotos están separadas por público, igual que la columna `productos.publico`:

```
imagenes/productos/
  hombre/    camisas, jeans, chaquetas, zapatos...
  mujer/     vestidos, blusas, faldas, bolsos...
  ninos/     ropa y calzado infantil
  unisex/    gorra, zapatillas, hoodie (se muestran en Hombre y en Mujer)
  CREDITOS.md   autor, licencia y fuente de cada foto
```

Los 62 productos de prueba (19 de hombre, 19 de mujer, 13 de niños y 11 unisex) usan fotos con licencia libre (dominio público, CC0, CC BY o CC BY-SA) de Wikimedia Commons y Flickr. Si agregas fotos de otra fuente, anota su licencia en `CREDITOS.md`.

En la tienda, el menú **Mujer · Hombre · Niños** filtra el catálogo (`/?publico=mujer`, `/?publico=hombre`, `/?publico=ninos`). En el panel de administración, el formulario del producto tiene el campo **Público**.

**Todas las fotos de una vez.** Pon las fotos en una carpeta y nombra cada una con el número del producto al inicio: `1001.jpg`, `1002-jean.png`, `1005_gorra.webp`. Luego:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/subir-imagenes.ps1
```

Se abre una ventana para elegir la carpeta (o agrega `-Carpeta "C:\ruta\a\mis\fotos"`). Todas se guardan en una sola transacción. Al final ves cuáles se subieron y cuáles se omitieron y por qué: no es imagen, el nombre no empieza con un número, el producto no existe, pesa más de 5 MB o hay dos fotos para el mismo producto.

**Una foto a un producto** (jpg, jpeg, png, webp o svg, máximo 5 MB):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/asignar-imagen.ps1 -Producto 1001
```

Se abre una ventana de Windows para elegir la foto. Si prefieres escribir la ruta, agrega `-Archivo "C:\ruta\a\tu\foto.jpg"` (en el Explorador: clic derecho sobre la foto > «Copiar como ruta de acceso»). El script copia la foto en la carpeta del público del producto, por ejemplo `imagenes/productos/hombre/producto-1001.jpg`, y guarda la ruta en la base. Recarga la tienda para verla. Para dejar el producto sin imagen usa `-Quitar` en lugar de `-Archivo`.

También puedes hacerlo a mano: copia el archivo a `imagenes/productos/<publico>/` y en DBeaver (conexión `catalog_db`) ejecuta:

```sql
UPDATE productos SET imagen_url = '/img/productos/hombre/mi-foto.jpg' WHERE id = 1001;
-- Productos por público:
SELECT publico, COUNT(*) FROM productos GROUP BY publico;
```

`imagen_url` también acepta una dirección completa de Internet (`https://...`). Si la ruta no existe, la tienda muestra «Imagen no disponible». Si lo haces a mano, la tienda puede seguir mostrando la imagen anterior hasta 60 s por la caché de `catalog-redis`; para verla al instante vacía la caché (sección 3.2). Los scripts lo hacen solos.

## 3. Conectarse a las bases

La tienda tiene **seis bases**, cada una exclusiva de su servicio y en su propia red privada de Docker. Ningún servicio puede abrir la base de otro.

| Contenedor | Motor | Servicio dueño | Qué guarda | Desde tu equipo |
|---|---|---|---|---|
| `auth-db` | PostgreSQL 17 | Auth | usuarios, roles, direcciones, sesiones revocadas, auditoría | DBeaver en `localhost:5433` |
| `catalog-db` | PostgreSQL 17 | Catalog | categorías, productos, variantes, cola de altas de stock | DBeaver en `localhost:5434` |
| `sales-db` | PostgreSQL 17 | Sales | inventario, pedidos, pagos simulados, movimientos | DBeaver en `localhost:5435` |
| `auth-redis` | Redis 8 | Auth | intentos de login (expiran a los 60 s) | `docker compose exec` (sin puerto publicado) |
| `catalog-redis` | Redis 8 | Catalog | caché de productos y categorías (TTL 60 s) | `docker compose exec` (sin puerto publicado) |
| `logs-db` | MongoDB 8 | Observability | logs de todos los servicios como documentos | MongoDB Compass en `localhost:27018` |

Los puertos de PostgreSQL y MongoDB solo se abren en este equipo (`127.0.0.1`) cuando la tienda se levanta con `compose.dbeaver.yaml` (paso 1). Las contraseñas están en tu `.env`. Para ver una sin abrir el archivo:

```powershell
Select-String -Path .env -Pattern '^(AUTH_DB|CATALOG_DB|SALES_DB|LOGS_DB|AUTH_REDIS|CATALOG_REDIS)_PASSWORD='
```

Si levantas la tienda solo con `docker compose up`, los puertos se cierran. Para dejarlos siempre abiertos en tu equipo agrega al `.env` la línea `COMPOSE_FILE=compose.yaml;compose.dbeaver.yaml`. El puerto 5432 queda libre para el PostgreSQL instalado en Windows.

### 3.1 PostgreSQL (auth-db, catalog-db, sales-db) con DBeaver

| Conexión | Host | Puerto | Base de datos | Usuario | Contraseña |
|---|---|---|---|---|---|
| Tienda - Auth | `localhost` | `5433` | `auth_db` | `auth_user` | `AUTH_DB_PASSWORD` |
| Tienda - Catalog | `localhost` | `5434` | `catalog_db` | `catalog_user` | `CATALOG_DB_PASSWORD` |
| Tienda - Sales | `localhost` | `5435` | `sales_db` | `sales_user` | `SALES_DB_PASSWORD` |

Pasos en DBeaver, para cada fila:

1. **Base de datos → Nueva conexión → PostgreSQL**.
2. Completa Host, Puerto, Base de datos, Usuario y Contraseña.
3. Si pide descargar el driver, acepta.
4. **Probar conexión** → **Finalizar**. Las tablas están en `Esquemas → public → Tablas`.

Sin DBeaver, también puedes entrar con `psql` dentro del contenedor (no necesita puertos ni contraseña):

```powershell
docker compose exec sales-db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
# Dentro: \dt lista las tablas, \q sale.
```

Cambia `sales-db` por `auth-db` o `catalog-db` para las otras.

| Base | Tablas |
|---|---|
| `auth_db` | roles, usuarios, direcciones, sesiones_revocadas, auditoria_eventos, schema_migrations |
| `catalog_db` | categorias, productos, variantes_producto, altas_inventario, schema_migrations |
| `sales_db` | inventario, pedidos, detalle_pedido, historial_estado_pedido, movimientos_inventario, pagos, carritos, carrito_detalle, notificaciones, eventos_outbox, schema_migrations |

El stock está en `sales_db.inventario` (no en Catalog). `inventario.variante_id` corresponde a `catalog_db.variantes_producto.id`, y `pedidos.usuario_id` a `auth_db.usuarios.id`. No hay llaves foráneas entre bases porque son bases distintas: la relación se mantiene por las llamadas HTTP internas entre servicios.

Consultas útiles en **Tienda - Sales**:

```sql
-- Últimos pedidos con su pago
SELECT p.id, p.nombre_cliente, p.total, p.estado, pg.estado AS pago, pg.referencia, pg.marca, pg.ultimos4
FROM pedidos p
LEFT JOIN pagos pg ON pg.pedido_id = p.id AND pg.estado IN ('aprobado', 'reembolsado')
ORDER BY p.fecha_pedido DESC
LIMIT 20;

-- Pagos por estado
SELECT estado, COUNT(*), SUM(monto) FROM pagos GROUP BY estado ORDER BY estado;

-- Stock bajo o agotado
SELECT variante_id, producto_id, stock FROM inventario WHERE stock <= 2 ORDER BY stock, variante_id;

-- Movimientos de una variante
SELECT creado_en, tipo, cantidad_delta, stock_anterior, stock_nuevo, pedido_id, motivo
FROM movimientos_inventario WHERE variante_id = 1003 ORDER BY creado_en DESC;
```

En **Tienda - Auth**:

```sql
SELECT u.id, u.correo, r.nombre AS rol, u.activo, u.creado_en
FROM usuarios u JOIN roles r ON r.id = u.rol_id ORDER BY u.id;

-- Sesiones cerradas (logout) que aún no expiran
SELECT id AS jti, expira_en FROM sesiones_revocadas ORDER BY expira_en DESC;
```

En **Tienda - Catalog**:

```sql
SELECT p.id, p.nombre, p.precio, v.id AS variante, v.talla, v.color, v.sku
FROM productos p JOIN variantes_producto v ON v.producto_id = p.id
WHERE p.activo ORDER BY p.id, v.id;
```

En cualquiera, para ver las migraciones aplicadas:

```sql
SELECT version, aplicada_en FROM schema_migrations ORDER BY version;
```

> Usa DBeaver para **consultar**. Si modificas datos a mano (por ejemplo el stock), no quedan registrados en `movimientos_inventario`; para eso usa el panel de administración. Si cambias productos o categorías a mano en `catalog_db`, la tienda puede mostrar el dato anterior hasta 60 s por la caché de Redis (ver 3.2).

### 3.2 Redis (auth-redis, catalog-redis, event-bus)

Redis no publica puertos: se usa `redis-cli` dentro del contenedor. La contraseña se toma de la variable del propio contenedor, así que no hace falta escribirla. DBeaver Community no abre Redis.

```powershell
# Abrir una consola de Redis (escribe exit para salir)
docker compose exec catalog-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'
docker compose exec auth-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'
docker compose exec event-bus sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'
```

**¿Por qué Catalog tiene dos bases?** `catalog-db` (PostgreSQL) es la fuente de verdad: ahí se escribe todo. `catalog-redis` es solo una copia temporal de las lecturas más pedidas (60 s); si se vacía no se pierde nada, porque Catalog vuelve a leer de PostgreSQL.

**catalog-redis · caché del catálogo (patrón cache-aside).** Abre la tienda (o llama a `GET /api/productos`) y luego, dentro de la consola:

```
KEYS catalog:*                         # catalog:productos:publicos, catalog:categorias:lista, catalog:productos:detalle:<id>
TTL catalog:productos:publicos         # segundos que le quedan (máximo 60)
GET catalog:categorias:lista           # el JSON guardado
FLUSHDB                                # vacía la caché; se reconstruye sola desde catalog-db
```

**Demostración automática** (cambia un precio directo en PostgreSQL y muestra que la tienda sigue leyendo la copia de Redis hasta borrarla; al final restaura todo). Diagramas en [Arquitectura](ARQUITECTURA.md#por-qué-catalog-tiene-dos-bases):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/demo-cache.ps1 -ProbarCaida
```

Qué probar:

1. Ejecuta `FLUSHDB`, abre la tienda y vuelve a ejecutar `KEYS catalog:*`: las claves reaparecen (primera lectura desde PostgreSQL, guardada en Redis).
2. Como administrador, edita un producto en el panel: su clave `catalog:productos:detalle:<id>` y la lista desaparecen al instante (invalidación) y se vuelven a crear en la siguiente lectura.
3. `docker compose stop catalog-redis`: la tienda sigue mostrando productos (lee de PostgreSQL) y `docker compose logs catalog` muestra `dependency_unavailable`. Luego `docker compose start catalog-redis`.

El stock **no** se guarda en la caché: siempre se consulta en vivo a Sales. Los scripts `cargar-datos-prueba.ps1`, `asignar-imagen.ps1` y `subir-imagenes.ps1` vacían esta caché automáticamente después de escribir en `catalog-db`.

**event-bus · bus de eventos en tiempo real (pub/sub).** No guarda datos: Sales publica cada evento en el canal `tienda:tiempo-real` y todas las réplicas de Realtime lo reciben y lo envían a sus navegadores. Para verlo pasar, abre la consola de `event-bus` y ejecuta:

```
SUBSCRIBE tienda:tiempo-real           # deja la consola escuchando (Ctrl+C para salir)
```

Luego, como administrador, cambia el stock de una variante en el panel: en la consola aparece el mensaje `{"evento":"inventory:update",...}` y la tienda abierta en otra pestaña se actualiza sola. `PUBSUB NUMSUB tienda:tiempo-real` muestra cuántas réplicas de Realtime están escuchando.

Para probar que los WebSockets están distribuidos, levanta dos réplicas: `docker compose up -d --scale realtime=2`. El Gateway reparte las conexiones entre ambas, y cada navegador sigue recibiendo cada evento una sola vez. Vuelve a una réplica con `--scale realtime=1`.

**auth-redis · intentos de login.** Intenta iniciar sesión con una clave incorrecta y, dentro de la consola:

```
KEYS auth:login:*                      # auth:login:ip:<ip> y auth:login:cuenta:<correo>
GET auth:login:cuenta:ana@tienda.test  # número de intentos en la ventana actual
PTTL auth:login:cuenta:ana@tienda.test # milisegundos hasta que se reinicia el contador
```

Con 8 intentos de la misma cuenta (o 30 de la misma IP) en 60 s, Auth responde `429` con `Retry-After`. Como el contador vive en Redis, el límite se comparte entre todas las réplicas de Auth y sobrevive a un reinicio del servicio. Si Redis cae, Auth sigue funcionando con un contador en memoria y lo registra como `dependency_unavailable`.

### 3.3 MongoDB (logs-db)

Observability lee los archivos de log de cada servicio cada 5 s (`LOG_INGEST_INTERVAL_MS`) y los guarda como documentos en MongoDB. La consola de administración (`http://localhost:5175`) consulta MongoDB a través de Observability.

| Dato | Valor |
|---|---|
| Base de datos | `observability` |
| Usuario | `logs_user` (`LOGS_DB_USER`) |
| Contraseña | `LOGS_DB_PASSWORD` |
| Colecciones | `logs` (un documento por registro) e `ingest_offsets` (hasta qué byte se leyó cada archivo) |

**Con MongoDB Compass** (requiere `compose.dbeaver.yaml`): **New connection** y pega la cadena, reemplazando la contraseña:

```
mongodb://logs_user:<LOGS_DB_PASSWORD>@localhost:27018/?authSource=admin
```

**Sin Compass**, con `mongosh` dentro del contenedor:

```powershell
docker compose exec logs-db sh -c 'mongosh -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin observability'
```

Consultas útiles (en `mongosh`, o en la barra de filtros de Compass):

```js
db.logs.countDocuments()                                                   // total de registros ingeridos
db.logs.find({ level: 'error' }).sort({ timestamp: -1 }).limit(10)          // últimos errores
db.logs.find({ event: 'payment_rejected' }).sort({ timestamp: -1 })         // pagos rechazados
db.logs.find({ requestId: '<X-Request-ID>' }).sort({ timestamp: 1 })        // una petición en todos los servicios
db.logs.aggregate([{ $group: { _id: '$service', total: { $sum: 1 } } }])   // registros por servicio
db.logs.getIndexes()                                                       // índices, incluido el TTL de 14 días
db.ingest_offsets.find()                                                   // progreso de la ingesta por archivo
```

Qué probar:

1. Haz una compra en la tienda y espera unos segundos: `db.logs.find({ event: 'payment_approved' })` muestra el registro.
2. Copia el `requestId` de ese documento y búscalo: aparecen los registros del Gateway, Sales y Catalog de la misma compra.
3. `docker compose restart observability`: `countDocuments()` no se duplica, porque la ingesta continúa desde `ingest_offsets`.
4. Los documentos se borran solos a los 14 días (índice TTL sobre `timestamp`), igual que la retención de los archivos.

### 3.4 Comprobar todas las bases de una vez

```powershell
docker compose ps --format 'table {{.Service}}\t{{.Status}}'
docker compose exec auth-db pg_isready
docker compose exec catalog-db pg_isready
docker compose exec sales-db pg_isready
docker compose exec auth-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning ping'
docker compose exec catalog-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning ping'
docker compose exec event-bus sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning ping'
docker compose exec logs-db mongosh --quiet --eval 'db.adminCommand({ ping: 1 })'
```

Cada servicio también lo comprueba en su `/health/ready`: Auth (PostgreSQL + Redis), Catalog (PostgreSQL + Redis), Sales (PostgreSQL), Realtime (event-bus) y Observability (MongoDB). Si una base no responde, ese endpoint devuelve `503` con el nombre de la dependencia en los logs.

## 4. Pruebas manuales en la tienda

El **plan completo, en orden** (login, compra con dos clientes, preparar, reparto con la ruta más corta, seguimiento, sumar pedidos, mensajes, entrega y caídas) está en [Pruebas manuales](PRUEBAS_MANUALES.md#plan-de-pruebas-paso-a-paso), junto con la explicación de cómo funciona cada servicio. Aquí quedan las pruebas puntuales.

### Pago con tarjeta simulada (cliente)

Entra como `ana@tienda.test`, agrega productos a la bolsa y pulsa **Continuar al pago**.

| Tarjeta | Resultado esperado |
|---|---|
| 4242 4242 4242 4242 (Visa) | Aprobado: comprobante, pedido nuevo, stock descontado |
| 5555 5555 5555 4444 (Mastercard) | Aprobado |
| 3782 822463 10005 (Amex, CVV de 4 dígitos) | Aprobado |
| 4000 0000 0000 0002 | Rechazado por el banco emisor: sin pedido ni descuento |
| 4000 0000 0000 9995 | Fondos insuficientes |
| 5105 1051 0510 5100 | Tarjeta bloqueada |
| Cualquier otro número | El servidor lo rechaza: solo acepta tarjetas de prueba |

Usa cualquier vencimiento futuro (por ejemplo 12/30) y cualquier CVV.

Qué revisar:

- La tarjeta gira al escribir el CVV y detecta la marca.
- Un número mal escrito se marca antes de enviar.
- Un doble clic en **Pagar** no crea dos pedidos.
- Comprar la camiseta talla L dos veces: la segunda compra debe decir que no hay stock y que no se cobró.
- En **Mis pedidos** aparece el estado del pago.
- En DBeaver (Sales), el pago tiene solo la marca y los últimos 4 dígitos, nunca el número completo ni el CVV.

### Administración

Entra como `admin@tienda.test` y abre **Administración**.

- **Usuarios**: crea una cuenta, cambia su rol o desactívala.
- **Pedidos**: cambia el pedido 1002 a «preparando» y luego cancela otro pedido pagado. El stock se devuelve y el pago pasa a «reembolsado».
- Un cliente (`ana@tienda.test`) no debe poder entrar a Administración.
- La tienda no muestra logs en ninguna pantalla, ni siquiera al administrador.

### Envío y repartos

- Al pagar, busca la dirección y elige el resultado de la lista; el pin se ajusta tocando el mapa. **Envío normal** es la opción por defecto (sale el próximo día laborable desde las 08:00). **Servicio exprés** se activa con un clic, solo de lunes a sábado de 09:00 a 15:00 y si el camino más corto llega en menos de 1 hora.
- Los repartidores salen de lunes a sábado, de 08:00 a 16:00. Fuera de ese horario el botón **Enviar** está desactivado. Para probar de noche o en domingo: `ENTREGAS_SIN_HORARIO=true` en el `.env` y `docker compose -f compose.yaml -f compose.dbeaver.yaml up -d sales`.
- En **Repartos**, al marcar pedidos aparece la **Ruta más corta** (Dijkstra sobre las calles reales de Quito). Cada cliente del viaje ve en su seguimiento el recorrido completo, las paradas en orden y el regreso. A un repartidor que ya salió se le pueden sumar pedidos: «se suma a su ruta».
- Las calles salen de OpenStreetMap (datos © colaboradores de OpenStreetMap, licencia ODbL), en `services/sales/data/quito-calles.bin`. Para regenerarlas: `node scripts/generar-red-calles.cjs --descargar`.

### Mensajes

- El botón flotante **Mensajes** (abajo a la derecha) abre un chat tipo WhatsApp, a cualquier hora. El cliente conversa con la tienda; el administrador ve la lista de chats, cambia de cliente con ← y puede empezar un **+ Nuevo chat**.
- ✓ = enviado, ✓✓ azul = visto. Todo queda en la tabla `mensajes` de `sales-db`.

### Consola de logs (otra ventana)

Abre `http://localhost:5175` y entra como `admin@tienda.test`.

- Revisa indicadores, gráficas y registros. Pulsa un Request ID para ver la misma petición en Gateway, Sales y Catalog. Filtra por nivel `warn` para ver los pagos rechazados.
- Entra con `ana@tienda.test`: la consola responde «Esta consola es solo para administradores» y no abre el panel.
- `Invoke-WebRequest http://localhost:3000/api/logs` responde `404`: la API de la tienda no publica los logs.
- `docker compose stop observability`: la tienda sigue vendiendo y la consola muestra que el servicio no está disponible. Luego `docker compose start observability`.

### Tolerancia a fallos

```powershell
docker compose stop sales
# La tienda sigue mostrando productos con un aviso de stock no disponible; el pago responde con error sin cobrar.
docker compose start sales
```

## 5. Pruebas automáticas

Sin Docker. Usan simulaciones en memoria de PostgreSQL, Redis y MongoDB, así que no necesitan la tienda levantada:

```powershell
node --test tests/realtime.test.cjs client/test/orderTracking.test.js client/test/apiError.test.js client/test/tarjeta.test.js scripts/test-api-gateway.cjs scripts/test-catalog-errors.cjs scripts/test-logging.cjs scripts/test-auth.cjs scripts/test-pagos.cjs scripts/test-observabilidad.cjs
node --test scripts/test-repartos.cjs scripts/test-entregas.cjs scripts/test-mensajes.cjs scripts/test-avisos.cjs client/test/envio.test.js client/test/recorrido.test.js client/test/geocodificar.test.js
npm.cmd test --prefix services/catalog
npm.cmd test --prefix services/observability
npm.cmd test --prefix services/realtime
npm.cmd run lint --prefix client
npm.cmd run build --prefix client
npm.cmd test --prefix admin-console
npm.cmd run lint --prefix admin-console
npm.cmd run build --prefix admin-console
```

Resultado esperado: 51 pruebas aprobadas en la primera línea (salvo un caso de `test-auth` que ya fallaba: «Google crea la cuenta…» responde 500 en vez de 401), las de repartos, entregas, mensajes y avisos sin fallos en la segunda, 5 en Catalog (caché con Redis simulado), 15 en Observability (ingesta a MongoDB simulado) y 2 en la consola de administración, todas con 0 fallidas. En Observability aparece 1 omitida: es la prueba de equivalencia contra un MongoDB real, que solo corre si defines `MONGO_TEST_URL`. Para correrla, con la tienda levantada con `compose.dbeaver.yaml`:

```powershell
$env:MONGO_TEST_URL = 'mongodb://logs_user:<LOGS_DB_PASSWORD>@localhost:27018/?authSource=admin'
npm.cmd test --prefix services/observability
```

Usa una base temporal y la borra al terminar: no toca la colección `logs` de la tienda.

Prueba de punta a punta contra la tienda levantada (crea productos y pedidos de prueba):

```powershell
$env:ADMIN_CORREO = 'admin@tienda.test'
$env:ADMIN_PASSWORD = 'Prueba123!'
node scripts/e2e-docker.mjs
```

Resultado esperado: 16 aprobadas, 0 fallidas. Usa la consola en `http://localhost:5175` para los logs (cámbiala con `$env:CONSOLA_URL`).

## 6. Problemas frecuentes

| Síntoma | Causa y solución |
|---|---|
| `required variable ... is missing a value` | Falta esa variable en `.env`. Compárala con `.env.example`. |
| Las bases no tienen tablas | Imágenes viejas. Ejecuta `docker compose up -d --build --wait`. |
| `port is already allocated` | Otro proyecto usa 3000, 5173, 5175, 5433-5435 o 27018. Detenlo con `docker compose -p <nombre> stop`. |
| DBeaver o Compass: «Connection refused» | La tienda no se levantó con `compose.dbeaver.yaml`. Repite el paso 1. |
| Compass: «Authentication failed» | Falta `?authSource=admin` al final de la cadena, o la contraseña no es la de `LOGS_DB_PASSWORD`. Si cambiaste esa contraseña después del primer arranque, MongoDB conserva la anterior: borra el volumen con `docker compose down` y `docker volume rm tienda-ropa_logs_db_data` (pierdes solo los logs ingeridos; los archivos siguen en `logs/` y se vuelven a ingerir). |
| `redis-cli`: `NOAUTH` o `WRONGPASS` | Usa el comando con `-a "$REDIS_PASSWORD"` entre comillas simples, como en la sección 3.2, para que la variable se lea dentro del contenedor. |
| Cambié un producto en DBeaver y la tienda no lo muestra | Es la caché de `catalog-redis` (máximo 60 s). Espera o vacíala con `FLUSHDB` (sección 3.2). |
| El panel de Observabilidad no muestra registros recientes | La ingesta corre cada 5 s. Revisa `docker compose logs observability`; si MongoDB no responde, `/health/ready` de Observability devuelve 503. |
| Tildes como «?» al cargar datos | Usa el script `cargar-datos-prueba.ps1`, que envía el SQL en UTF-8. Repetirlo corrige los textos. |
| Google: `Error 400: origin_mismatch` | En Google Cloud Console → Credenciales → cliente OAuth, agrega `http://localhost:5173` y `http://127.0.0.1:5173` en **Orígenes autorizados de JavaScript**. Espera unos minutos y abre la tienda con esa misma dirección. |
| Ver errores de un servicio | `docker compose logs --tail 100 sales` (o `auth`, `catalog`, `api-gateway`, `observability`). |

## Tolerancia a fallos

Levanta un proyecto aislado con nombre `tienda-verificacion-local`. Usa un override local de Compose que publique el Gateway en `127.0.0.1:3100:3000`, el frontend en `127.0.0.1:5174:5173` y la consola de administración en `127.0.0.1:5176:5175` con `ports: !override`. Antes de compilar el frontend, asigna `VITE_API_URL=http://localhost:3100` en PowerShell. Conserva el mismo nombre de proyecto al cargar los datos y al consultar los logs.

```powershell
$env:PROYECTO_PRUEBA = 'tienda-verificacion-local'
$env:API_URL = 'http://localhost:3100'
$env:CONSOLA_URL = 'http://localhost:5176'
$env:ADMIN_CORREO = 'admin@tienda.test'
$env:ADMIN_PASSWORD = Read-Host 'Contraseña del administrador ficticio'
powershell.exe -ExecutionPolicy Bypass -File .\scripts\cargar-datos-prueba.ps1 -Proyecto $env:PROYECTO_PRUEBA
node scripts/e2e-docker.mjs
node scripts/e2e-fallos.mjs
node scripts/verify-websockets.mjs
```

La prueba de fallos detiene Sales, Catalog, Auth y Observability por separado y los vuelve a iniciar. Con Observability detenido comprueba que la tienda sigue disponible y que la consola de logs responde `502` y se recupera al reiniciarlo. Comprueba la recuperación de un alta de stock que sobrevive a un reinicio de Catalog, la disponibilidad de las lecturas independientes y el rechazo controlado de las operaciones que necesitan el destino detenido.
