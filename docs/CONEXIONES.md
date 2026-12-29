# Conexiones: levantar la tienda y conectarse a cada base

Cómo levantar los 15 contenedores, qué cuentas usar, cómo entrar a cada base (PostgreSQL con la terminal o DBeaver, MongoDB con Compass y los tres Redis con `redis-cli`) y qué hacer si algo no arranca. Las pruebas, paso a paso, están en [Pruebas manuales](PRUEBAS_MANUALES.md). Parte de la documentación de la tienda Lunaria: el índice de todos los documentos está en el [README](../README.md#documentación).

Todos los comandos son de **PowerShell** y se escriben desde la carpeta `tienda-ropa-distribuidos`.

> Las contraseñas no están en este documento. Las de las bases están en el archivo `.env` (no se sube a GitHub).

## Índice

- [1. Levantar la tienda](#1-levantar-la-tienda)
- [2. Usuarios y datos de prueba](#2-usuarios-y-datos-de-prueba)
- [3. Conectarse a las bases](#3-conectarse-a-las-bases)
- [4. Problemas frecuentes](#4-problemas-frecuentes)

## 1. Levantar la tienda

```powershell
if (-not (Test-Path -LiteralPath '.env')) { Copy-Item -LiteralPath '.env.example' -Destination '.env' }
notepad.exe .env   # completa las contraseñas vacías (el comando para generarlas está dentro del archivo)

docker compose -f compose.yaml -f compose.dbeaver.yaml up -d --build --wait
docker compose ps
```

- La primera vez tarda unos minutos, porque construye las imágenes. `--build` es importante: sin él, Docker puede reutilizar imágenes viejas y las bases quedan sin tablas.
- Debes ver **15 contenedores** `healthy`: frontend, admin-console, api-gateway, auth, catalog, sales, realtime, observability, las 3 bases PostgreSQL (auth-db, catalog-db, sales-db), los 3 Redis (auth-redis, catalog-redis y event-bus, el bus de eventos) y MongoDB (logs-db).
- `compose.dbeaver.yaml` abre los puertos de las bases (`5433`, `5434`, `5435` y `27018`) para DBeaver y Compass, solo en `127.0.0.1`. Sin ese archivo la tienda funciona igual, pero no podrás conectarte a las bases desde Windows. Para no tener que escribirlo cada vez, agrega `COMPOSE_FILE=compose.yaml;compose.dbeaver.yaml` a tu `.env`.
- Tienda: http://localhost:5173 · API: http://localhost:3000 · Consola de logs (solo administradores, otra ventana): http://localhost:5175.
- Si el Gateway o el frontend no arrancan con «port is already allocated», otro proyecto usa los puertos 3000 o 5173. Revisa con `docker ps` y detén ese proyecto con `docker compose -p <nombre> stop`.

Para ver en cualquier momento si el sistema está completo:

```powershell
curl.exe -s http://localhost:3000/health/ready
docker compose ps
```

`health/ready` responde `{"status":"ready",...}` cuando Auth, Catalog y Sales están listos (con sus bases y sus Redis). Si falta algo, dice cuál. Para comprobar también cada servicio por separado y que las rutas de lectura respondan:

```powershell
Invoke-RestMethod 'http://localhost:3000/health'
Invoke-RestMethod 'http://localhost:3000/health/ready'
Invoke-RestMethod 'http://localhost:3000/api/auth/health'

$rutas = '/api/productos', '/api/categorias', '/api/inventario', '/api/pedidos'
foreach ($ruta in $rutas) {
    $respuesta = Invoke-WebRequest -UseBasicParsing "http://localhost:3000$ruta"
    [pscustomobject]@{ Ruta = $ruta; Estado = [int]$respuesta.StatusCode }
}
```

Si ejecutas los servicios sin Docker ([Arquitectura · Ejecutar en local sin Docker](ARQUITECTURA.md#ejecutar-en-local-sin-docker)), también puedes consultar cada uno directamente:

```powershell
Invoke-RestMethod 'http://localhost:3001/health/ready'
Invoke-RestMethod 'http://localhost:3002/health/ready'
Invoke-RestMethod 'http://localhost:3003/health'
Invoke-RestMethod 'http://localhost:3003/health/ready'
```

Para apagar todo:

```powershell
docker compose stop        # detiene los contenedores y conserva todo
docker compose down        # borra los contenedores; los datos se conservan
docker compose down -v     # CUIDADO: borra también las bases
```

Para volver a levantar después de un `stop`: `docker compose up -d --wait`.

## 2. Usuarios y datos de prueba

**Las bases empiezan limpias.** Los datos no se suben a GitHub: cada uno tiene sus propias bases en su Docker (en volúmenes) y no ve las cuentas ni los pedidos de los demás. En el primer arranque, las migraciones crean las tablas y solo esto:

| Base           | Trae al primer arranque                                                  | No trae                                                 |
| -------------- | ------------------------------------------------------------------------ | ------------------------------------------------------- |
| `auth-db`    | Los roles (cliente, administrador)                                       | **Ningún usuario, ni siquiera el administrador** |
| `catalog-db` | Las categorías                                                          | Ningún producto                                        |
| `sales-db`   | 4 repartidores (Carlos Vega, Daniela Ríos, Mateo Salas, Lucía Paredes) | Stock, pedidos y pagos                                  |

Las fotos de los productos sí vienen en el repositorio (carpeta `imagenes/`).

Para tener usuarios y datos hay dos opciones. Elige **una** y **no las mezcles en la misma tienda**.

| Si…                                                                  | Usa                                                                                                                                            |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Acabas de clonar el repositorio y quieres probar todo rápido         | **Opción B** (recomendada): un comando y tienes administrador, clientes, 62 productos con foto, stock para comprar y pedidos de ejemplo |
| Quieres una tienda con tus propias cuentas y cargar tú los productos | **Opción A**                                                                                                                            |

### Opción A: cuentas propias

1. **Crea el administrador.** El registro público siempre crea clientes, así que el primer administrador se crea con un script. Elige tú el correo y la contraseña:

   ```powershell
   docker compose exec -e ADMIN_CORREO=admin@lunaria.com -e ADMIN_PASSWORD=<la-que-quieras> -e ADMIN_NOMBRE=Administrador auth node scripts/crear-admin.cjs
   ```

   El mismo comando sirve para crear otro administrador o cambiarle la contraseña a uno existente. En la base solo queda el hash bcrypt de la contraseña.
2. **Crea los clientes** desde **Crear cuenta** en la tienda (http://localhost:5173).
3. **Carga los productos** desde el panel de administración (`/admin`): el catálogo empieza vacío. Para la foto, escribe la ruta de una imagen de `imagenes/productos/` (ver [Imágenes de los productos](#imágenes-de-los-productos)) y agrega stock a cada variante.

> En la tienda del equipo (la que ya tiene nuestras cuentas y los 62 productos) se usó esta opción: **ahí no ejecutes el script de la opción B**.

### Opción B: datos ficticios (proyecto de prueba)

Con la tienda ya levantada (paso 1), un solo comando carga cuentas, productos, stock y pedidos de ejemplo:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/cargar-datos-prueba.ps1
```

Úsalo en una tienda **nueva** (por ejemplo, recién clonada) o en un proyecto aparte con `-Proyecto <nombre>`. **No lo ejecutes en una tienda que ya tenga cuentas propias (opción A)**: mezclaría las cuentas ficticias con las reales.

| Base           | Archivo                               | Qué carga                                                                       |
| -------------- | ------------------------------------- | -------------------------------------------------------------------------------- |
| `auth-db`    | `database/datos-prueba/auth.sql`    | 3 cuentas, 2 direcciones, 1 evento de auditoría                                 |
| `catalog-db` | `database/datos-prueba/catalog.sql` | 62 productos con foto y sus variantes                                            |
| `sales-db`   | `database/datos-prueba/sales.sql`   | Stock de las 12 variantes, 3 pedidos, 4 pagos simulados, movimientos e historial |

Se puede ejecutar varias veces sin duplicar datos. Los ids de prueba empiezan en 1001. Envía el SQL en UTF-8 y vacía la caché de `catalog-redis` al terminar.

| Correo                | Rol           | Clave          |
| --------------------- | ------------- | -------------- |
| `admin@tienda.test` | Administrador | `Prueba123!` |
| `ana@tienda.test`   | Cliente       | `Prueba123!` |
| `luis@tienda.test`  | Cliente       | `Prueba123!` |

**Casos preparados en los datos ficticios:**

| Dato                                            | Para probar                                     |
| ----------------------------------------------- | ----------------------------------------------- |
| Camiseta básica talla L negro: 1 unidad        | Comprar la última unidad                       |
| Jean slim talla L azul: 0 unidades              | Producto agotado                                |
| Pedido 1001 de Ana: entregado, pago aprobado    | Historial y seguimiento                         |
| Pedido 1002 de Luis: pendiente, pago aprobado   | Cambiar estado o cancelar desde administración |
| Pedido 1003 de Ana: cancelado, pago reembolsado | Reembolso simulado                              |
| Pago SIM-PRUEBA-1004 de Luis: rechazado         | Pago rechazado sin pedido                       |

### Repartidores

Las migraciones crean 4 repartidores: **Carlos Vega**, **Daniela Ríos**, **Mateo Salas** y **Lucía Paredes**. Se activan, desactivan o agregan desde **Repartidores** en el panel. En la tienda del equipo, Mateo y Lucía están desactivados para las pruebas.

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

`imagen_url` también acepta una dirección completa de Internet (`https://...`). Si la ruta no existe, la tienda muestra «Imagen no disponible». Si lo haces a mano, la tienda puede seguir mostrando la imagen anterior hasta 60 s por la caché de `catalog-redis`; para verla al instante vacía la caché con `FLUSHDB` ([sección 3.4](#34-redis-auth-redis-catalog-redis-y-event-bus)). Los scripts `cargar-datos-prueba.ps1`, `asignar-imagen.ps1` y `subir-imagenes.ps1` lo hacen solos.

## 3. Conectarse a las bases

La tienda tiene **seis bases** más el bus de eventos, cada una exclusiva de su servicio y en su propia red privada de Docker. Ningún servicio puede abrir la base de otro.

| Contenedor        | Motor         | Servicio dueño   | Qué guarda                                                                      | Desde tu equipo                                      |
| ----------------- | ------------- | ----------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `auth-db`       | PostgreSQL 17 | Auth              | usuarios, roles, direcciones, sesiones revocadas, auditoría                     | DBeaver en `localhost:5433` o `psql`             |
| `catalog-db`    | PostgreSQL 17 | Catalog           | categorías, productos, variantes, cola de altas de stock. **No el stock** | DBeaver en `localhost:5434` o `psql`             |
| `sales-db`      | PostgreSQL 17 | Sales             | stock, pedidos, pagos, avisos, entregas, viajes, repartidores, mensajes          | DBeaver en `localhost:5435` o `psql`             |
| `auth-redis`    | Redis 8       | Auth              | intentos de login (expiran a los 60 s)                                           | `docker compose exec` (sin puerto publicado)       |
| `catalog-redis` | Redis 8       | Catalog           | caché de productos y categorías (TTL 60 s)                                     | `docker compose exec` (sin puerto publicado)       |
| `event-bus`     | Redis 8       | Sales → Realtime | nada: solo transporta los avisos (pub/sub)                                       | `docker compose exec` (sin puerto publicado)       |
| `logs-db`       | MongoDB 8     | Observability     | logs de todos los servicios como documentos                                      | MongoDB Compass en `localhost:27018` o `mongosh` |

Las tres PostgreSQL usan el puerto interno 5432 porque cada una es un contenedor distinto con su propia IP dentro de Docker. En tu PC no pueden repetirse, por eso se publican como 5433, 5434 y 5435. El puerto 5432 queda libre para el PostgreSQL instalado en Windows.

### 3.1 Contraseñas y puertos

Las contraseñas están en tu `.env` (no se sube al repositorio). Para verlas sin abrir el archivo:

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

Los comandos de terminal de esta guía (`psql`, `redis-cli`, `mongosh`) no las necesitan: las toman del propio contenedor. Solo DBeaver y Compass las piden. Los puertos de PostgreSQL y MongoDB solo se abren en este equipo (`127.0.0.1`) cuando la tienda se levanta con `compose.dbeaver.yaml` ([paso 1](#1-levantar-la-tienda)); un `docker compose up` sin ese archivo los vuelve a cerrar.

### 3.2 PostgreSQL desde la terminal (psql)

Lo cómodo es dividir la terminal de VS Code en 3 (botón **Dividir terminal**) y abrir una base en cada una:

```powershell
docker compose exec auth-db    psql -U auth_user    -d auth_db
docker compose exec catalog-db psql -U catalog_user -d catalog_db
docker compose exec sales-db   psql -U sales_user   -d sales_db
```

Otra forma, que toma usuario y base de las variables del contenedor (cambia `sales-db` por `auth-db` o `catalog-db`):

```powershell
docker compose exec sales-db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

Aparece el prompt, por ejemplo `auth_db=#`. Ahí se escribe SQL (cada consulta termina en `;`). `\dt` lista las tablas y `\q` sale.

> Escribe el SQL **dentro** de esa consola. Si lo pasas desde PowerShell con `sh -c "..."`, Windows PowerShell 5.1 borra las comillas y la consulta llega vacía.

**Mira siempre el inicio de la línea** para saber en qué base estás. Cada base solo tiene sus propias tablas:

| Si dice...       | Estás en... | Tablas                                                                                                                                                                                                                                                                          |
| ---------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth_db=#`    | Usuarios     | `roles`, `usuarios`, `direcciones`, `sesiones_revocadas`, `auditoria_eventos`, `schema_migrations`                                                                                                                                                                  |
| `catalog_db=#` | Catálogo    | `categorias`, `productos`, `variantes_producto`, `altas_inventario`, `schema_migrations`                                                                                                                                                                              |
| `sales_db=#`   | Ventas       | `inventario`, `pedidos`, `detalle_pedido`, `historial_estado_pedido`, `movimientos_inventario`, `pagos`, `entregas`, `viajes`, `repartidores`, `mensajes`, `notificaciones`, `carritos`, `carrito_detalle`, `eventos_outbox`, `schema_migrations` |

El stock está en `sales_db.inventario` (no en Catalog). `inventario.variante_id` corresponde a `catalog_db.variantes_producto.id`, y `pedidos.usuario_id` a `auth_db.usuarios.id`. No hay llaves foráneas entre bases porque son bases distintas: la relación se mantiene por las llamadas HTTP internas entre servicios.

Errores típicos y qué significan:

| Ves                                          | Qué pasó                                                       | Qué hacer                                                                                                           |
| -------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| El prompt cambia a `auth_db-#` (con `-`) | La consulta no terminó: falta el `;`                          | Escribe `;` y presiona **Enter**                                                                             |
| `syntax error at or near "SELECT"`         | Se juntaron dos consultas porque a la primera le faltó el `;` | Vuelve a escribir solo la consulta que querías                                                                      |
| `relation "productos" does not exist`      | Escribiste la consulta en la base equivocada                     | Usa la terminal de la base correcta (tabla de arriba). Este error demuestra que cada servicio tiene su base separada |
| Abajo aparece `:` y no vuelve el prompt    | El resultado no cabe en la pantalla                              | Presiona **q**                                                                                                 |

### 3.3 PostgreSQL con DBeaver y consultas útiles

En DBeaver: **Base de datos → Nueva conexión → PostgreSQL**, una por base:

| Conexión           | Host          | Puerto | Base de datos  | Usuario          | Contraseña (`.env`)  |
| ------------------- | ------------- | ------ | -------------- | ---------------- | ----------------------- |
| Usuarios (Auth)     | `localhost` | 5433   | `auth_db`    | `auth_user`    | `AUTH_DB_PASSWORD`    |
| Catálogo (Catalog) | `localhost` | 5434   | `catalog_db` | `catalog_user` | `CATALOG_DB_PASSWORD` |
| Ventas (Sales)      | `localhost` | 5435   | `sales_db`   | `sales_user`   | `SALES_DB_PASSWORD`   |

1. Completa Host, Puerto, Base de datos, Usuario y Contraseña.
2. Si pide descargar el driver, acepta.
3. **Probar conexión** → **Finalizar**.
4. Para ver una tabla: **conexión → `public` → Tablas → doble clic → pestaña Datos**. Presiona **F5** después de cada acción en la tienda para ver lo nuevo.

> Si otro contenedor usa el puerto 5435 (por ejemplo `postgres_taller`), detenlo antes con `docker stop postgres_taller`.

> Usa DBeaver para **consultar**. Si modificas datos a mano (por ejemplo el stock), no quedan registrados en `movimientos_inventario`; para eso usa el panel de administración. Si cambias productos o categorías a mano en `catalog_db`, la tienda puede mostrar el dato anterior hasta 60 s por la caché de Redis ([sección 3.4](#34-redis-auth-redis-catalog-redis-y-event-bus)).

**auth_db (usuarios):**

```sql
SELECT u.id, u.nombre, u.correo, r.nombre AS rol, u.activo, u.password_hash
FROM usuarios u JOIN roles r ON r.id = u.rol_id ORDER BY u.id;
SELECT * FROM roles;
SELECT accion, entidad, entidad_id, creado_en FROM auditoria_eventos ORDER BY id DESC LIMIT 10;

-- Sesiones cerradas (logout) que aún no expiran
SELECT id AS jti, expira_en FROM sesiones_revocadas ORDER BY expira_en DESC;
```

La contraseña nunca se guarda tal cual: solo su hash bcrypt (`$2b$10$...`).

**catalog_db (productos):**

```sql
SELECT publico, COUNT(*) FROM productos GROUP BY publico;
SELECT id, nombre, precio, imagen_url FROM productos ORDER BY id LIMIT 10;
SELECT p.id, p.nombre, p.precio, v.id AS variante, v.talla, v.color, v.sku
FROM productos p JOIN variantes_producto v ON v.producto_id = p.id
WHERE p.activo ORDER BY p.id, v.id;
```

**sales_db (stock, pedidos y pagos):**

```sql
SELECT variante_id, producto_id, stock FROM inventario ORDER BY variante_id LIMIT 10;
SELECT id, nombre_cliente, total, estado, fecha_pedido FROM pedidos ORDER BY id;
SELECT referencia, pedido_id, estado, monto, marca, ultimos4 FROM pagos ORDER BY id;
SELECT pedido_id, estado_anterior, estado_nuevo, fecha_cambio FROM historial_estado_pedido ORDER BY id;
SELECT usuario_id, nombre_cliente, autor, texto, creado_en, leido_en FROM mensajes ORDER BY id;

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

De la tarjeta solo quedan la marca y los últimos 4 dígitos.

**Contar todo de un vistazo (sales_db).** Repítela después de cada acción y verás qué números suben:

```sql
SELECT 'pedidos' AS tabla, COUNT(*) FROM pedidos
UNION ALL SELECT 'detalle_pedido', COUNT(*) FROM detalle_pedido
UNION ALL SELECT 'pagos', COUNT(*) FROM pagos
UNION ALL SELECT 'movimientos_inventario', COUNT(*) FROM movimientos_inventario
UNION ALL SELECT 'historial_estado_pedido', COUNT(*) FROM historial_estado_pedido
UNION ALL SELECT 'notificaciones', COUNT(*) FROM notificaciones
UNION ALL SELECT 'entregas', COUNT(*) FROM entregas
UNION ALL SELECT 'mensajes', COUNT(*) FROM mensajes;
```

En cualquiera de las tres, para ver las migraciones aplicadas:

```sql
SELECT version, aplicada_en FROM schema_migrations ORDER BY version;
```

### 3.4 Redis (auth-redis, catalog-redis y event-bus)

Los Redis no se abren en DBeaver (la versión gratuita no los soporta) y no tienen puerto hacia Windows: se entra por la terminal. El comando toma la contraseña del propio contenedor, así que no hace falta escribirla. Lo cómodo es una terminal por Redis, lado a lado.

```powershell
docker compose exec auth-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'
docker compose exec catalog-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'
docker compose exec event-bus sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'
```

Aparece el prompt `127.0.0.1:6379>`. `PING` responde `PONG`. Para salir: `exit`. Qué hace cada uno: [README · Las tres bases Redis](../README.md#las-tres-bases-redis).

#### auth-redis: intentos fallidos de inicio de sesión

Cada intento de login suma 1 a dos contadores que se borran solos a los 60 segundos: uno por **cuenta** (máximo 8) y otro por **IP** (máximo 30). Al pasar el máximo, la tienda responde «Demasiados intentos de inicio de sesión» (`429` con `Retry-After`).

1. `KEYS *`: normalmente vacío (`(empty array)`).
2. En la tienda, intenta entrar con un cliente (por ejemplo `dario@gmail.com`) y una contraseña **mal escrita** 2 o 3 veces.
3. `KEYS *`: aparecen `auth:login:cuenta:dario@gmail.com` y `auth:login:ip:<ip>`.
4. `GET auth:login:cuenta:dario@gmail.com`: el número de intentos, por ejemplo `"3"`.
5. `TTL auth:login:cuenta:dario@gmail.com`: los segundos que faltan para que se borre (de 60 hacia abajo; `PTTL` lo da en milisegundos). Al llegar a 0, `KEYS *` vuelve a salir vacío.
6. Para ver el bloqueo, haz **9 intentos fallidos en menos de 60 segundos** (la ventana empieza en el primer intento y no se alarga). Del 1 al 8 sale «Correo o contraseña incorrectos»; **el 9.º** responde «Demasiados intentos de inicio de sesión». Si vas lento, el contador expira a los 60 s y empieza de cero.
7. Mientras está bloqueada, **ni la contraseña correcta entra**. Al llegar `TTL` a 0 se desbloquea sola.

Como el contador vive en Redis, el límite se comparte entre todas las réplicas de Auth y sobrevive a un reinicio del servicio. La prueba completa con PostgreSQL y MongoDB está en la [sección 2.2](PRUEBAS_MANUALES.md#22-login-postgresql--redis--mongodb).

#### catalog-redis: caché de productos

Guarda por 60 segundos una copia de las consultas públicas más pedidas. Si no está, Catalog la lee de PostgreSQL y la vuelve a guardar (*cache-aside*). `catalog-db` es la fuente de verdad; si la caché se vacía no se pierde nada.

1. Recarga la tienda y escribe `KEYS *` (o `KEYS catalog:*`): aparecen `catalog:productos:publicos` y `catalog:categorias:lista`.
2. `TTL catalog:productos:publicos`: baja de 60 a 0.
3. `GET catalog:productos:publicos`: el JSON con los productos.
4. Espera un minuto y repite `KEYS *`: la clave desapareció. Recarga la tienda y vuelve a aparecer.
5. Abre el detalle de un producto: aparece `catalog:productos:detalle:<id>`.
6. `FLUSHDB` vacía la caché; abre la tienda y las claves reaparecen (primera lectura desde PostgreSQL, guardada en Redis).
7. Como administrador, edita un producto en el panel: su clave `catalog:productos:detalle:<id>` y la lista desaparecen al instante (invalidación) y se vuelven a crear en la siguiente lectura.

El stock **no** se guarda en la caché: siempre se consulta en vivo a Sales.

**Demostración automática** (cambia un precio directo en PostgreSQL y muestra que la tienda sigue leyendo la copia de Redis hasta borrarla; al final restaura todo). Tabla de pasos y diagramas en [Arquitectura · ¿Por qué Catalog tiene dos bases?](ARQUITECTURA.md#por-qué-catalog-tiene-dos-bases):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/demo-cache.ps1               # pausa en cada paso, ideal para exponer
powershell -ExecutionPolicy Bypass -File scripts/demo-cache.ps1 -ProbarCaida  # además apaga Redis
```

#### event-bus: el bus de eventos del tiempo real

No guarda nada (por eso `KEYS *` siempre está vacío): solo transporta mensajes de Sales a Realtime, que los envía por WebSocket a cada navegador.

1. `PUBSUB CHANNELS`: muestra `tienda:tiempo-real`, señal de que Realtime está escuchando. `PUBSUB NUMSUB tienda:tiempo-real` muestra cuántas réplicas de Realtime escuchan.
2. `SUBSCRIBE tienda:tiempo-real`: la terminal se queda escuchando.
3. En la tienda compra algo, o como admin cambia el estado de un pedido o el stock de una variante.
4. En la terminal aparece al instante el mensaje (`order:new`, `order:status`, `inventory:update`, `notice:new`...). Es el mismo que después llega al navegador por WebSocket, y la tienda abierta en otra pestaña se actualiza sola.
5. Ctrl+C para dejar de escuchar.

Para probar que los WebSockets están distribuidos, levanta dos réplicas: `docker compose up -d --scale realtime=2`. El Gateway reparte las conexiones entre ambas, y cada navegador sigue recibiendo cada evento una sola vez. Vuelve a una réplica con `docker compose up -d --scale realtime=1`.

### 3.5 MongoDB (logs-db)

Observability lee los archivos de log de cada servicio cada 5 s (`LOG_INGEST_INTERVAL_MS`) y los guarda como documentos en MongoDB. La consola de administración (`http://localhost:5175`) consulta MongoDB a través de Observability.

| Dato          | Valor                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------- |
| Base de datos | `observability`                                                                                 |
| Usuario       | `logs_user` (`LOGS_DB_USER`)                                                                  |
| Contraseña   | `LOGS_DB_PASSWORD`                                                                              |
| Colecciones   | `logs` (un documento por registro) e `ingest_offsets` (hasta qué byte se leyó cada archivo) |

**Desde la terminal**, con `mongosh` dentro del contenedor (sin escribir la contraseña):

```powershell
docker compose exec logs-db sh -c 'mongosh -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin observability'
```

**Con MongoDB Compass.** Mongo **no se abre en DBeaver gratis**: se usa MongoDB Compass (gratis, de mongodb.com/products/compass). Necesita el puerto 27018, que se abre con `compose.dbeaver.yaml` (igual que las bases PostgreSQL). Las conexiones `localhost:27017` o `27020` que ya tengas son de otros proyectos. La cadena de conexión es `mongodb://logs_user:<LOGS_DB_PASSWORD>@localhost:27018/?authSource=admin`.

1. Copia la dirección con la contraseña al portapapeles **sin mostrarla en pantalla** (PowerShell, desde la carpeta del proyecto):

   ```powershell
   $p = ((Select-String -Path .env -Pattern '^LOGS_DB_PASSWORD=').Line -split '=', 2)[1].Trim(); Set-Clipboard -Value "mongodb://logs_user:$p@localhost:27018/?authSource=admin"
   ```
2. En Compass pulsa **+ Add new connection**.
3. Activa el interruptor **Edit Connection String** (arriba a la derecha del cuadro URI).
4. Clic dentro de **URI**, **Ctrl + A** y **Ctrl + V**.
5. En **Name** escribe `Lunaria logs` y pulsa **Save & Connect**.
6. A la izquierda: **Lunaria logs → observability → logs**.
7. Para ver primero lo más nuevo: **Options → Sort** `{ "timestamp": -1 }` y **Find**.

> No pegues el portapapeles en otro lado (tiene la contraseña). Al terminar, copia cualquier otra cosa para borrarla.

**Filtros útiles en Compass** (barra **Filter** y **Find**):

| Filtro                                         | Muestra                                    |
| ---------------------------------------------- | ------------------------------------------ |
| `{ "service": "auth" }`                      | Todo lo que hizo Auth                      |
| `{ "event": "login_failed" }`                | Intentos de inicio de sesión fallidos     |
| `{ "event": "login_succeeded" }`             | Inicios de sesión correctos               |
| `{ "status": 429 }`                          | Intentos bloqueados por demasiados errores |
| `{ "event": "payment_approved" }`            | Compras aprobadas                          |
| `{ "event": "payment_rejected" }`            | Pagos rechazados                           |
| `{ "service": "catalog", "level": "error" }` | Errores del catálogo                      |
| `{ "level": "error" }`                       | Errores                                    |

**Consultas en `mongosh`:**

```js
db.logs.countDocuments()                                                   // total de registros ingeridos
db.logs.find().sort({ timestamp: -1 }).limit(5)                            // los 5 más recientes
db.logs.find({ level: 'error' }).sort({ timestamp: -1 }).limit(10)          // últimos errores
db.logs.find({ event: 'payment_rejected' }).sort({ timestamp: -1 })         // pagos rechazados
db.logs.find({ requestId: '<X-Request-ID>' }).sort({ timestamp: 1 })        // una petición en todos los servicios
db.logs.aggregate([{ $group: { _id: '$service', total: { $sum: 1 } } }])   // registros por servicio
db.logs.getIndexes()                                                       // índices, incluido el TTL de 14 días
db.ingest_offsets.find()                                                   // progreso de la ingesta por archivo
```

Qué probar:

1. Haz una compra en la tienda y espera unos segundos: `db.logs.find({ event: 'payment_approved' })` muestra el registro. Se llena sola con todo lo que pasa en la tienda, con unos 5 segundos de retraso.
2. Copia el `requestId` de ese documento y búscalo: aparecen los registros del Gateway, Sales y Catalog de la misma compra.
3. `docker compose restart observability`: `countDocuments()` no se duplica, porque la ingesta continúa desde `ingest_offsets`.
4. Los documentos se borran solos a los 14 días (índice TTL sobre `timestamp`), igual que la retención de los archivos.

### 3.6 Comprobar todas las bases de una vez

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

## 4. Problemas frecuentes

| Síntoma                                                             | Causa y solución                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `required variable ... is missing a value`                         | Falta esa variable en `.env`. Compárala con `.env.example`.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Las bases no tienen tablas                                           | Imágenes viejas. Ejecuta `docker compose up -d --build --wait`.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `port is already allocated`                                        | Otro proyecto o programa usa 3000, 5173, 5175, 5433-5435 o 27018 (por ejemplo un PostgreSQL instalado en Windows o `postgres_taller`). Revisa con `docker ps` y detenlo con `docker compose -p <nombre> stop`.                                                                                                                                                                                                                                                                         |
| DBeaver o Compass: «Connection refused» / `connect ECONNREFUSED` | La tienda no se levantó con `compose.dbeaver.yaml`. Ejecuta `docker compose -f compose.yaml -f compose.dbeaver.yaml up -d --wait` y reconecta (clic derecho → **Reconectar**).                                                                                                                                                                                                                                                                                                   |
| DBeaver: «password authentication failed»                          | Revisa la contraseña de `.env`, sin comillas ni espacios. Si la cambiaste después de crear la base, la vieja sigue vigente; solo `docker compose down -v` la reinicia, y eso **borra los datos**.                                                                                                                                                                                                                                                                                |
| Compass: «Authentication failed»                                   | La contraseña quedó mal copiada (un espacio, una letra o el texto `LOGS_DB_PASSWORD=`) o falta `?authSource=admin` al final de la cadena: repite el paso 1 de la [sección 3.5](#35-mongodb-logs-db). Si cambiaste esa contraseña después del primer arranque, MongoDB conserva la anterior: borra el volumen con `docker compose down` y `docker volume rm tienda-ropa_logs_db_data` (pierdes solo los logs ingeridos; los archivos siguen en `logs/` y se vuelven a ingerir). |
| `redis-cli`: `NOAUTH` o `WRONGPASS`                            | Usa el comando con `-a "$REDIS_PASSWORD"` entre comillas simples, como en la [sección 3.4](#34-redis-auth-redis-catalog-redis-y-event-bus), para que la variable se lea dentro del contenedor.                                                                                                                                                                                                                                                                                             |
| Cambié un producto en DBeaver y la tienda no lo muestra             | Es la caché de `catalog-redis` (máximo 60 s). Espera o vacíala con `FLUSHDB`.                                                                                                                                                                                                                                                                                                                                                                                                         |
| Los productos no se ven                                              | Revisa con `docker compose ps` que `catalog` y `catalog-db` estén `healthy`.                                                                                                                                                                                                                                                                                                                                                                                                        |
| La consola de logs no muestra registros recientes                    | La ingesta corre cada 5 s. Revisa `docker compose logs observability`; si MongoDB no responde, `/health/ready` de Observability devuelve 503.                                                                                                                                                                                                                                                                                                                                            |
| Tildes como «?» al cargar datos                                    | Usa el script `cargar-datos-prueba.ps1`, que envía el SQL en UTF-8. Repetirlo corrige los textos.                                                                                                                                                                                                                                                                                                                                                                                         |
| Google: `Error 400: origin_mismatch`                               | En Google Cloud Console → Credenciales → cliente OAuth, agrega `http://localhost:5173` y `http://127.0.0.1:5173` en **Orígenes autorizados de JavaScript**. Espera unos minutos y abre la tienda con esa misma dirección.                                                                                                                                                                                                                                                      |
| Ver errores de un servicio                                           | `docker compose logs --tail 100 sales` (o `auth`, `catalog`, `realtime`, `api-gateway`, `observability`).                                                                                                                                                                                                                                                                                                                                                                        |
