# Pruebas manuales: plan paso a paso, pruebas detalladas y caídas

Qué probar y en qué orden, qué debe pasar y en qué base se comprueba. Antes de empezar, la tienda debe estar levantada y conviene tener abiertas las bases: ver [Conexiones](CONEXIONES.md). Cómo funciona cada servicio por dentro: [Arquitectura](ARQUITECTURA.md#cómo-funciona-por-dentro). Parte de la documentación de la tienda Lunaria: el índice de todos los documentos está en el [README](../README.md#documentación).

Todos los comandos son de **PowerShell** y se escriben desde la carpeta `tienda-ropa-distribuidos`.

> Las contraseñas no están en este documento. Las de las bases están en el archivo `.env` (no se sube a GitHub); las de las cuentas las conoce quien las creó.

## Índice

- [1. Plan de pruebas paso a paso](#1-plan-de-pruebas-paso-a-paso)
- [2. Pruebas detalladas](#2-pruebas-detalladas)
- [3. Caídas de servicios y bases](#3-caídas-de-servicios-y-bases)
- [4. Pruebas automáticas](#4-pruebas-automáticas)
- [5. Resumen](#5-resumen)

## 1. Plan de pruebas paso a paso

### Cuándo hacerlo

Los repartidores salen **de lunes a sábado, de 08:00 a 16:00** (hora de Quito). El servicio exprés se puede pedir de **09:00 a 15:00**. Las compras y los mensajes funcionan **a cualquier hora**, pero un pedido solo se puede enviar con el repartidor dentro de la jornada. Por eso el plan completo se hace un **día laborable entre 09:00 y 15:00**: así se prueba también el exprés.

- **Domingo no salen repartos.** Si se prueba en domingo o de noche, se activa el modo demostración: `ENTREGAS_SIN_HORARIO=true` en el `.env` y `docker compose -f compose.yaml -f compose.dbeaver.yaml up -d sales`. Así el exprés se puede pedir y el normal sale el mismo día. Al terminar se quita esa línea y se repite el comando.
- En el mapa la moto va **5 veces más rápido** que en la realidad (`REPARTO_ACELERACION=5`): un tramo de 15 minutos se recorre en unos 3. Los tiempos que se muestran al cliente son los reales. `REPARTO_ACELERACION=1` en el `.env` lo pone en tiempo real.

### Antes de empezar (5 minutos)

```powershell
docker compose -f compose.yaml -f compose.dbeaver.yaml up -d --wait
docker compose ps                                  # 15 contenedores "healthy"
curl.exe -s http://localhost:3000/health/ready     # {"status":"ready",...}
```

Abre estas ventanas. Cada pestaña guarda su propia sesión, así que en el mismo navegador puede haber un cliente distinto por pestaña:

| Ventana                        | Quién                                                  | Dirección                      |
| ------------------------------ | ------------------------------------------------------- | ------------------------------- |
| A                              | Cliente 1 (Dario): `dario@gmail.com`                  | http://localhost:5173           |
| B                              | Cliente 2 (Xavier): `xavier@gmail.com`, otra pestaña | http://localhost:5173           |
| C                              | Administrador: `admin@lunaria.com`, en incógnito     | http://localhost:5173/admin     |
| D                              | Consola de logs (administrador)                         | http://localhost:5175           |
| DBeaver / Compass / terminales | Las bases                                               | Los comandos están justo abajo |

### Cómo entrar a cada base desde la terminal

Abre una terminal de PowerShell por base en la carpeta `tienda-ropa-distribuidos` (en VS Code: **Terminal → Dividir terminal** para tenerlas lado a lado). Ningún comando pide contraseña: la toman del propio contenedor.

**Los tres Redis** (no tienen puerto hacia Windows ni se abren en DBeaver; solo por terminal):

```powershell
docker compose exec auth-redis    sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'   # intentos de login
docker compose exec catalog-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'   # caché del catálogo
docker compose exec event-bus     sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'   # bus de eventos
```

Aparece `127.0.0.1:6379>`. Escribe `PING` y debe responder `PONG`. Comandos útiles:

| Redis         | Comando                                                                                              | Qué muestra                                                                                 |
| ------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| auth-redis    | `KEYS *` · `GET auth:login:cuenta:dario@gmail.com` · `TTL auth:login:cuenta:dario@gmail.com` | Los intentos fallidos y cuántos segundos faltan para que se borren                          |
| catalog-redis | `KEYS *` · `TTL catalog:productos:publicos` · `FLUSHDB`                                      | La caché, cuánto le queda (60 s) y cómo vaciarla                                          |
| event-bus     | `SUBSCRIBE tienda:tiempo-real`                                                                     | Cada evento en vivo (compras, estados, mensajes) mientras usas la tienda. Sal con `Ctrl+C` |

Para salir de cualquiera: `exit`. Explicación completa de cada Redis: [Conexiones · 3.4](CONEXIONES.md#34-redis-auth-redis-catalog-redis-y-event-bus).

**Las tres PostgreSQL** (también se pueden abrir con DBeaver: [Conexiones · 3.3](CONEXIONES.md#33-postgresql-con-dbeaver-y-consultas-útiles)):

```powershell
docker compose exec auth-db    psql -U auth_user    -d auth_db
docker compose exec catalog-db psql -U catalog_user -d catalog_db
docker compose exec sales-db   psql -U sales_user   -d sales_db
```

Escribe el SQL dentro de esa consola, terminado en `;`. `\dt` lista las tablas y `\q` sale.

**MongoDB (logs)** (también con Compass: [Conexiones · 3.5](CONEXIONES.md#35-mongodb-logs-db)):

```powershell
docker compose exec logs-db sh -c 'mongosh -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin observability'
```

Por ejemplo, `db.logs.find().sort({ timestamp: -1 }).limit(5)` muestra los 5 últimos logs. `exit` sale.

**Cómo saber en qué consola estás** (si escribes un comando de Redis en psql, no pasa nada):

| Prompt                | Estás en                                                  |
| --------------------- | --------------------------------------------------------- |
| `127.0.0.1:6379>`     | Redis                                                     |
| `auth_db=#`           | PostgreSQL, listo para un comando                         |
| `auth_db-#`           | PostgreSQL esperando el `;` que falta: escríbelo y Enter  |
| `observability>`      | MongoDB                                                   |

### Probar los tres Redis paso a paso

Cada prueba usa dos ventanas lado a lado: **la terminal de ese Redis** (comandos de arriba) y **el navegador**.

#### auth-redis: el contador de intentos de login

1. En auth-redis: `GET auth:login:cuenta:dario@gmail.com` → `(nil)` (aún no hay intentos).
2. En la tienda, intenta entrar con `dario@gmail.com` y una contraseña mal escrita, 3 veces.
3. `GET auth:login:cuenta:dario@gmail.com` → `"3"`. Cuenta **cada** intento, también los correctos.
4. `TTL auth:login:cuenta:dario@gmail.com` → por ejemplo `45`: segundos que le quedan al contador antes de borrarse solo.
5. Falla hasta pasar de 8: la tienda dice «Demasiados intentos». Ahora el `TTL` sí es el tiempo que falta para poder entrar.
6. Cuando `TTL` da `-2`, el contador ya no existe: puedes entrar de nuevo.

| Respuesta  | Significa                                           |
| ---------- | --------------------------------------------------- |
| `(nil)`    | No hay contador: no hubo intentos en el último minuto |
| `"5"`      | 5 intentos en esta ventana de 60 s                   |
| `TTL` = 45 | Faltan 45 s para que el contador se borre             |
| `TTL` = -2 | La clave no existe (ya se borró)                     |

#### catalog-redis: la copia del catálogo dura 60 segundos

Hay que **apagar solo catalog-db**. catalog-redis debe seguir encendido, porque ahí está la copia; si apagas los dos, la tienda falla al instante y Redis pierde la copia (no guarda nada en disco).

1. Con todo encendido, abre o recarga la tienda (http://localhost:5173): eso crea la copia.
2. En catalog-redis: `TTL catalog:productos:publicos` → un número positivo (por ejemplo `57`). Si da `-2`, recarga la tienda otra vez.
3. **Enseguida**, en otra terminal:
   ```powershell
   docker compose stop catalog-db
   ```
4. Recarga la tienda: **los productos siguen apareciendo** (salen de Redis). Repite `TTL catalog:productos:publicos` y verás que baja: 40, 30, 20…
5. Cuando dé `-2`, recarga: ahora sale error (sin copia y sin base).
6. Vuelve a encenderla:
   ```powershell
   docker compose start catalog-db
   ```

Haz los pasos 1 a 3 seguidos: los 60 s cuentan desde que se creó la copia, no desde que apagas la base. Un producto abierto tiene su propia copia (`catalog:productos:detalle:<id>`): solo se ve sin base si lo abriste en el último minuto.

| Apagas            | Resultado                                              |
| ----------------- | ------------------------------------------------------ |
| Solo catalog-db   | Productos visibles hasta que vence la copia (la prueba) |
| Solo catalog-redis | Todo normal: lee directo de PostgreSQL                 |
| Los dos           | Error inmediato                                        |

#### event-bus: ver los avisos en vivo

1. En event-bus: `SUBSCRIBE tienda:tiempo-real`. Responde:
   ```
   1) "subscribe"            ← ya estás escuchando
   2) "tienda:tiempo-real"   ← el canal
   3) (integer) 1            ← escuchas 1 canal
   Reading messages...       ← esperando: no está pasando nada en la tienda
   ```
   **No toques esa terminal**: cualquier tecla deja de escuchar.
2. En la tienda, con `dario@gmail.com`, escribe `hola` en Mensajes (o compra, o cambia el estado de un pedido como admin).
3. En la terminal aparece al instante:
   ```
   1) "message"
   2) "tienda:tiempo-real"
   3) "{\"evento\":\"chat:message\",\"salas\":[\"admins\"],\"datos\":{...},\"origen\":\"sales\",...}"
   ```
   `evento` es qué pasó, `salas` a quién va, `datos` el contenido y `origen` quién lo anunció. Una compra genera varios seguidos (`order:new`, `inventory:update`, `notice:new`).
4. Sal con `Ctrl+C`. Si entras otra vez y escribes `KEYS *`, sale vacío: el event-bus no guarda los mensajes, solo los reparte.

`PUBSUB NUMSUB tienda:tiempo-real` muestra cuántos escuchan: `1` es Realtime; `2` si además tienes otra terminal suscrita.

### Las pruebas, en orden

Marca cada casilla al comprobarla.

| #  | Qué haces                                                                                                                                                                                     | Dónde   | Qué debe pasar                                                                                                                                                                                                                      | Dónde se comprueba                                                                                                  |
| -- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| 1  | Inicia sesión con una contraseña mal escrita 3 veces                                                                                                                                         | A        | «Correo o contraseña incorrectos»                                                                                                                                                                                                 | `auth-redis`: `GET auth:login:cuenta:dario@gmail.com` sube ([sección 2.2](#22-login-postgresql--redis--mongodb)) |
| 2  | Inicia sesión bien con Dario; en B con Xavier; en C con el administrador                                                                                                                      | A, B, C  | Cada uno entra con su rol; el cliente no puede abrir `/admin`                                                                                                                                                                      | `auth_db`: `SELECT u.id, u.correo, r.nombre AS rol FROM usuarios u JOIN roles r ON r.id = u.rol_id;`             |
| 3  | Navega el catálogo y filtra por Mujer / Hombre / Niños                                                                                                                                       | A        | Se ven las prendas con foto y stock                                                                                                                                                                                                  | `catalog-redis`: `KEYS catalog:*` (la caché se llena)                                                           |
| 4  | Dario agrega 2 prendas a la bolsa                                                                                                                                                              | A        | La bolsa flotante de abajo muestra miniaturas, cantidad y total                                                                                                                                                                      | —                                                                                                                   |
| 5  | Pagar: busca una dirección del **norte** (ej. «Av. 6 de Diciembre y Naciones Unidas»), elige el resultado, ajusta el pin, deja **Envío normal** y paga con 4242 4242 4242 4242 | A        | Comprobante; el pedido sale «el próximo día laborable»                                                                                                                                                                           | `sales_db`: `pedidos`, `pagos` (solo marca y 4 dígitos), `entregas`                                         |
| 6  | Xavier compra con una dirección del **centro** (ej. «Plaza Grande») y marca **Servicio exprés**                                                                                | B        | Exprés solo si llega en menos de 1 hora y es de 09:00 a 15:00; si no, la opción aparece desactivada con el motivo                                                                                                                  | `entregas.tipo_envio = 'hoy'`                                                                                      |
| 7  | Mira la campana del administrador                                                                                                                                                              | C        | «Por preparar…» de cada compra, al instante                                                                                                                                                                                       | `sales_db`: `notificaciones`                                                                                     |
| 8  | En **Por preparar**, marca las dos compras como preparadas                                                                                                                               | C        | Pasan a **Repartos**; cada cliente recibe «Pedido preparado»                                                                                                                                                                 | `historial_estado_pedido`                                                                                          |
| 9  | En **Repartos**, marca los dos pedidos                                                                                                                                                   | C        | Aparece **Ruta más corta**: orden de entrega, minutos de llegada, km y regreso, con el mapa por calles                                                                                                                        | —                                                                                                                   |
| 10 | Elige a **Carlos** y pulsa **Enviar 2 pedidos**                                                                                                                                    | C        | Los dos pedidos pasan a «en camino»; cada cliente recibe «Va en camino»                                                                                                                                                          | `viajes`, `entregas.viaje_id` y `orden`                                                                        |
| 11 | Abre **Mis pedidos → seguimiento** en A y en B                                                                                                                                          | A, B     | Los dos ven **el mismo viaje completo**: la moto 🛵 por las calles, las 2 paradas en orden, su casa como 🏠 «Tu casa» y el regreso punteado a la tienda. La lista «Ruta del repartidor» termina en «Regresa a la tienda» | —                                                                                                                   |
| 12 | Dario hace una **tercera compra**; el admin la prepara y en Repartos elige «Carlos · en camino con 2 — se suma a su ruta»                                                            | A, C     | La vista previa empieza donde va la moto; al pulsar **Sumar a su ruta**, A y B ven la ruta nueva **sin recargar** y el que ya esperaba recibe «Ruta actualizada»                                                       | `entregas.orden` cambia                                                                                            |
| 13 | Dario pulsa el botón flotante **Mensajes** y escribe a la tienda                                                                                                                        | A        | El mensaje sale con ✓                                                                                                                                                                                                               | `sales_db`: `mensajes`                                                                                           |
| 14 | El admin abre **Mensajes**, toca el chat de Dario y responde; con ← cambia al chat de Xavier; prueba **+ Nuevo chat**                                                             | C        | La respuesta aparece en A sin recargar; al verla, el admin ve ✓✓ azul                                                                                                                                                              | `mensajes.leido_en`                                                                                                |
| 15 | Escribe «es urgente» como cliente                                                                                                                                                            | A o B    | En la campana del admin llega como **Emergencia**                                                                                                                                                                              | `notificaciones.tipo = 'emergencia'`                                                                               |
| 16 | Cuando el repartidor llega a la primera casa, ese cliente pulsa **Ya lo recibí**                                                                                                        | A o B    | El repartidor sigue a la siguiente parada desde donde está; el otro cliente recibe «Tu entrega es la siguiente»                                                                                                                   | `pedidos.estado = 'entregado'`                                                                                     |
| 17 | El segundo cliente no confirma                                                                                                                                                                 | —       | A los 2 minutos de llegar se da por recibido solo; Carlos regresa a la tienda y llega «Repartidor disponible»                                                                                                                      | `viajes.estado`: `regresando` → `terminado`                                                                   |
| 18 | Abre la consola de logs y busca el Request ID de un pago                                                                                                                                       | D        | Se ve la misma petición en Gateway y Sales                                                                                                                                                                                          | MongoDB `observability.logs` (Compass)                                                                             |
| 19 | Apaga y enciende cada base y cada Redis                                                                                                                                                        | Terminal | Lo que debe pasar en cada caso está en la [sección 3](#3-caídas-de-servicios-y-bases)                                                                                                                                              | [Resumen](#5-resumen)                                                                                                 |

Si algo no sale como dice la columna «Qué debe pasar», anota el paso y revisa `docker compose logs --tail 50 sales` (o `auth`, `catalog`, `realtime`).

> Los pedidos #2 y #3 que ya existen tienen el pin cerca de La Carolina, porque se hicieron antes de corregir la búsqueda de direcciones. Se pueden enviar igual (salen el lunes 28/12), pero para ver una ruta clara conviene usar las compras nuevas de los pasos 5 y 6.

## 2. Pruebas detalladas

### 2.1 Ver cómo se llenan las bases

Deja abiertas las bases (terminal o DBeaver) y, después de cada acción, repite la consulta o presiona F5:

| Haces en la tienda                            | Mira en                                                                         | Verás                                                                       |
| --------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Creas una cuenta                              | auth_db → `usuarios`                                                         | La cuenta nueva, rol cliente, contraseña cifrada                            |
| Fallas la contraseña                         | auth-redis → `KEYS *`                                                        | Los contadores `auth:login:...`                                            |
| Recorres el catálogo                         | catalog-redis → `KEYS *`                                                     | La caché de productos                                                       |
| Pagas con `4000 0000 0000 9995` (rechazada) | sales_db → `pagos`                                                           | Un pago `rechazado`; `pedidos` no cambia                                 |
| Pagas con `4242 4242 4242 4242` (aprobada)  | sales_db → `pedidos`, `pagos`, `inventario`; event-bus con `SUBSCRIBE` | Pedido nuevo, pago `aprobado`, una unidad menos y el mensaje `order:new` |
| El admin prepara y envía el pedido           | sales_db → `historial_estado_pedido`, `entregas`                           | Cada cambio de estado con su hora y el repartidor                            |
| Se escriben en Mensajes                       | sales_db → `mensajes` (una conversación por cliente)                        | El texto exacto que escribieron                                              |
| Cancelas una compra                           | sales_db → `pagos`, `movimientos_inventario`                               | Pago `reembolsado` y el stock devuelto                                     |
| Cualquier acción                             | logs-db → `logs` (o la consola en :5175)                                     | Un registro por cada paso, con su request ID                                 |

### 2.2 Login: PostgreSQL + Redis + MongoDB

Qué hace cada base cuando alguien inicia sesión:

| Base                     | Qué guarda                                          | Qué se ve en la prueba                              |
| ------------------------ | ---------------------------------------------------- | ---------------------------------------------------- |
| PostgreSQL (`auth_db`) | Los usuarios y su contraseña cifrada                | Contra esto compara Auth la contraseña que escribes |
| Redis (`auth-redis`)   | Un contador de intentos que se borra solo a los 60 s | Cómo sube con cada error y cuándo bloquea          |
| Mongo (`logs`)         | La bitácora de todo lo que pasó                    | Cada intento: fallido, exitoso o bloqueado           |

**Ventanas abiertas:**

1. Terminal con auth_db: `docker compose exec auth-db psql -U auth_user -d auth_db`
2. Terminal con auth-redis: `docker compose exec auth-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'` (escribe `PING` → `PONG`)
3. Compass en **Lunaria logs → observability → logs**
4. La tienda en **Iniciar sesión**. En el ejemplo se usa `xavier@gmail.com`.

**Paso 1. El usuario en PostgreSQL** (terminal auth_db):

```sql
SELECT id, nombre, correo, activo, password_hash FROM usuarios;
```

La contraseña **no se guarda tal cual**: `password_hash` empieza con `$2` (bcrypt). Ni el administrador puede leerla. Al iniciar sesión, Auth calcula el hash de lo que escribes y lo compara.

**Paso 2. Redis vacío** (terminal auth-redis):

```
KEYS *
```

Responde `(empty array)`: nadie se equivocó en el último minuto.

**Paso 3. Equivocarse 3 veces.** En la tienda entra con `xavier@gmail.com` y una contraseña mal escrita, 3 veces. Sale «Correo o contraseña incorrectos». Enseguida, en auth-redis:

```
KEYS *
GET auth:login:cuenta:xavier@gmail.com
TTL auth:login:cuenta:xavier@gmail.com
```

- `KEYS *`: dos contadores, uno por **cuenta** (`auth:login:cuenta:xavier@gmail.com`) y otro por **IP** (`auth:login:ip:...`).
- `GET`: `"3"`, los intentos.
- `TTL`: segundos que faltan para que se borre (menos de 60, bajando).

En Compass, filtro `{ "event": "login_failed" }` ordenado por `{ "timestamp": -1 }`: tus 3 intentos con la hora.

**Paso 4. Se borra solo.** Espera un minuto y repite `KEYS *`: vuelve a salir vacío. Equivocarse pocas veces no tiene consecuencias.

**Paso 5. El bloqueo (hay que ir rápido).** El límite es **8 intentos por cuenta en 60 segundos**; el reloj empieza en el primer intento y no se alarga.

1. Haz **9 intentos fallidos seguidos** en menos de un minuto.
2. Del 1 al 8: «Correo o contraseña incorrectos». **El 9.º**: «Demasiados intentos de inicio de sesión».
3. En auth-redis: `GET auth:login:cuenta:xavier@gmail.com` muestra `"9"` o más; `TTL` dice cuánto falta para el desbloqueo.
4. Escribe la contraseña **correcta**: **tampoco entra**. Mientras dura el bloqueo nadie entra a esa cuenta, ni el dueño: así se frena a quien intenta adivinar contraseñas.
5. En Compass, filtro `{ "status": 429 }`: los intentos bloqueados (429 = demasiados intentos).

**Paso 6. Desbloqueo.** Cuando `TTL` llega a 0, `KEYS *` sale vacío. Entra con la contraseña correcta: ahora sí. En Compass, `{ "event": "login_succeeded" }` muestra la entrada.

> Si después de equivocarte `KEYS *` sale vacío, pasó más de un minuto: repite los errores y consulta enseguida.

**Para explicarlo:** PostgreSQL es el dueño de los usuarios (valida la contraseña cifrada). Redis es la memoria rápida y temporal (cuenta los errores un minuto y bloquea). Mongo es la bitácora (deja constancia de cada intento).

### 2.3 Una compra: antes y después en cada base

La idea: mirar las 3 bases **antes** de comprar, comprar, y mirar **después** para ver qué cambió en cada una. Usa las 3 terminales de la [sección 3.2](CONEXIONES.md#32-postgresql-desde-la-terminal-psql).

**Antes de comprar.** En **auth_db**, anota el `id` de tu cliente (por ejemplo, xavier = 4):

```sql
SELECT id, nombre, correo FROM usuarios;
```

En **catalog_db**, busca la prenda y anota el `variante_id` de la talla y el color que vas a comprar (cambia `camiseta` por lo que quieras):

```sql
SELECT p.id, p.nombre, p.precio, v.id AS variante_id, v.talla, v.color
FROM productos p JOIN variantes_producto v ON v.producto_id = p.id
WHERE p.nombre ILIKE '%camiseta%';
```

En **sales_db**, el stock de esa variante (cambia `1003` por tu `variante_id`) y cuántos pedidos hay:

```sql
SELECT variante_id, stock FROM inventario WHERE variante_id = 1003;
SELECT count(*) FROM pedidos;
```

**La compra.** Con tu cliente en la tienda:

1. Agrega la prenda a la bolsa (misma talla y color).
2. En el pago, marca la casa en el mapa ([sección 2.6](#26-envío-normal-exprés-dirección-y-repartos)), escribe dirección y teléfono.
3. Elige **Envío normal** o activa **Servicio exprés**.
4. Tarjeta `4242 4242 4242 4242`, cualquier nombre, vencimiento `12/30`, CVV `123`.
5. **Pagar**: sale «Pago aprobado».

**Después de comprar.** En **catalog_db** repite la consulta: **no cambió nada**. Catalog solo guarda las prendas, su precio y fotos; no vende. **auth_db** tampoco cambia: Auth solo comprobó quién eras al iniciar sesión. En **sales_db** pasa todo. Ejecuta una por una:

```sql
-- 1. El pedido nuevo, en estado 'pendiente'. usuario_id es el id de auth_db
SELECT id, usuario_id, nombre_cliente, total, estado FROM pedidos ORDER BY id DESC LIMIT 3;

-- 2. Qué se compró, con el precio congelado al momento de pagar
SELECT pedido_id, nombre_producto, talla, color, cantidad, precio_unitario FROM detalle_pedido ORDER BY id DESC LIMIT 3;

-- 3. El pago: solo marca y últimos 4 dígitos, nunca la tarjeta completa
SELECT pedido_id, monto, marca, ultimos4, estado FROM pagos ORDER BY id DESC LIMIT 3;

-- 4. El stock bajó
SELECT variante_id, stock FROM inventario WHERE variante_id = 1003;

-- 5. Por qué bajó: antes, después y qué pedido
SELECT variante_id, pedido_id, cantidad_delta, stock_anterior, stock_nuevo FROM movimientos_inventario ORDER BY id DESC LIMIT 3;

-- 6. Dónde y cuándo se entrega ('hoy' = exprés o mismo día; 'manana' = siguiente jornada)
SELECT pedido_id, direccion, referencia, tipo_envio, fecha_entrega, destino_lat, destino_lng FROM entregas ORDER BY pedido_id DESC LIMIT 3;
```

**Mongo (Compass)**: filtro `{ "event": "payment_approved" }`, orden `{ "timestamp": -1 }`: tu compra arriba.

**Avanzar el pedido y ver el historial.**

1. Como admin: **Por preparar** → marcarlo preparado; luego **Repartos** → enviarlo con un repartidor (solo de lunes a sábado, 08:00 a 16:00).
2. En sales_db:

```sql
SELECT pedido_id, estado_anterior, estado_nuevo, fecha_cambio FROM historial_estado_pedido ORDER BY id DESC LIMIT 5;
```

Se ve cada paso: `pendiente → preparando → enviado`, y al confirmar, `entregado`.

**Qué explicar:**

- **Auth** sabe quién eres. **Catalog** sabe qué se vende y a qué precio. **Sales** registra la venta: pedido, pago, stock, entrega e historial.
- Todo lo de Sales ocurre en **una sola transacción**: si el pago falla, el stock no baja y no queda pedido a medias.
- Cada servicio toca solo su base. Se relacionan por números (`usuario_id`, `variante_id`), sin JOIN entre bases.

### 2.4 Compras con dos clientes (y la última unidad)

**Ventanas:** cada una con su propia sesión.

| Ventana        | Dirección                  | Quién        |
| -------------- | --------------------------- | ------------- |
| A (normal)     | http://localhost:5173       | Cliente 1     |
| B (incógnito) | http://localhost:5173       | Cliente 2     |
| C (normal)     | http://127.0.0.1:5173/admin | Administrador |

`localhost` y `127.0.0.1` son sesiones distintas para el navegador: así el admin no reemplaza la sesión del cliente 1.

**Terminales:** T1 con `docker compose exec sales-db psql -U sales_user -d sales_db` y T2 con el event-bus escuchando (`SUBSCRIBE tienda:tiempo-real`, ver [sección 3.4](CONEXIONES.md#34-redis-auth-redis-catalog-redis-y-event-bus)).

**Foto del estado** (en T1, repítela después de cada paso):

```sql
SELECT (SELECT COUNT(*) FROM pedidos) AS pedidos,
       (SELECT COUNT(*) FROM pagos) AS pagos,
       (SELECT SUM(stock) FROM inventario) AS stock_total;
```

| Paso | Haces                                                                      | Compruebas en T1 / T2                                                                                                                                                                                           |
| ---- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Cliente 1 paga con `4000 0000 0000 9995`                                 | `SELECT id, usuario_id, estado, monto, motivo FROM pagos ORDER BY id;` → pago `rechazado`; pedidos y stock no cambian                                                                                      |
| 2    | Cliente 1 paga con `4242 4242 4242 4242`                                 | Pedido nuevo, pago `aprobado` con monto = total, `movimientos_inventario` con stock antes y después; en T2 `order:new` e `inventory:update`; en C la compra aparece sola                               |
| 3    | Cliente 2 compra con `5555 5555 5555 4444`                               | Segundo pedido con otro `usuario_id`. En sales-db solo está el número del usuario: su correo está en auth-db (`SELECT id, correo FROM usuarios;`). Cada servicio tiene su base y no hay JOIN entre bases |
| 4    | **Los dos compran la última unidad a la vez** (ver abajo)           | El stock queda en 0, nunca en -1; un solo pago aprobado                                                                                                                                                         |
| 5    | El cliente 2 abre la dirección del seguimiento de un pedido del cliente 1 | No lo puede ver: cada cliente solo ve sus pedidos                                                                                                                                                               |
| 6    | El admin sube el stock desde **Stock**                               | `inventario` cambia, `movimientos_inventario` registra el ajuste, T2 muestra `inventory:update` y A y B se actualizan solas                                                                               |

**Última unidad.** Busca una variante con 1 unidad (con los datos ficticios es la camiseta básica talla L negro):

```sql
SELECT variante_id, producto_id, stock FROM inventario WHERE stock = 1;
```

Su nombre, talla y color están en catalog-db (`SELECT v.id, p.nombre, v.talla, v.color FROM variantes_producto v JOIN productos p ON p.id = v.producto_id WHERE v.id = <variante_id>;`). Pon esa prenda en la bolsa de los dos clientes, llena los dos checkouts con `4242 4242 4242 4242` y pulsa **Pagar** en las dos ventanas a la vez. Uno compra; el otro recibe el aviso de que no hay stock y **no se le cobra nada**. Funciona porque la compra es una transacción que bloquea la fila del stock: el segundo espera, ve que no quedan unidades y se cancela entero.

### 2.5 Pago con tarjeta simulada

Entra con un cliente, agrega productos a la bolsa y pulsa **Continuar al pago**. Cómo funciona por dentro: [Arquitectura · Pagos simulados](PAGOS_SIMULADOS.md).

| Número                | Marca                    | Resultado esperado                                     |
| ---------------------- | ------------------------ | ------------------------------------------------------ |
| 4242 4242 4242 4242    | Visa                     | Aprobado: comprobante, pedido nuevo, stock descontado  |
| 5555 5555 5555 4444    | Mastercard               | Aprobado                                               |
| 3782 822463 10005      | Amex (CVV de 4 dígitos) | Aprobado                                               |
| 4000 0000 0000 0002    | Visa                     | Rechazado por el banco emisor: sin pedido ni descuento |
| 4000 0000 0000 9995    | Visa                     | Fondos insuficientes                                   |
| 5105 1051 0510 5100    | Mastercard               | Tarjeta reportada como bloqueada                       |
| Cualquier otro número | —                       | El servidor lo rechaza: solo acepta tarjetas de prueba |

Usa cualquier vencimiento futuro (MM/AA, por ejemplo 12/30) y cualquier CVV con el largo de la marca.

Qué revisar:

- La tarjeta gira al escribir el CVV y detecta la marca.
- Un número mal escrito se marca antes de enviar (Luhn, vencimiento, CVV).
- Un doble clic en **Pagar** no crea dos pedidos.
- Comprar la última unidad dos veces: la segunda compra debe decir que no hay stock y que no se cobró.
- En **Mis pedidos** aparece el estado del pago.
- En DBeaver (Sales), el pago tiene solo la marca y los últimos 4 dígitos, nunca el número completo ni el CVV.

**Prueba rápida en PowerShell** (con los datos ficticios de la [opción B](CONEXIONES.md#opción-b-datos-ficticios-proyecto-de-prueba); usa una variante que exista en tu base):

```powershell
$api = 'http://localhost:3000'
$login = Invoke-RestMethod "$api/api/auth/login" -Method Post -ContentType 'application/json' -Body (@{ correo = 'ana@tienda.test'; password = 'Prueba123!' } | ConvertTo-Json)
$h = @{ Authorization = "Bearer $($login.token)"; 'Idempotency-Key' = [guid]::NewGuid().ToString() }
$cuerpo = @{
    items = @(@{ variante_id = 1; cantidad = 1 })
    entrega = @{ lat = -0.19; lng = -78.47; direccion = 'Calle de prueba 123'; telefono = '0990000000'; tipo_envio = 'hoy' }
    tarjeta = @{ numero = '4242424242424242'; titular = 'CLIENTE PRUEBA'; vencimiento = '12/30'; cvv = '123' }
} | ConvertTo-Json -Depth 4
Invoke-RestMethod "$api/api/pagos/checkout" -Method Post -Headers $h -ContentType 'application/json' -Body $cuerpo
# Repetir con la misma $h devuelve el mismo pago con repetido = true.
Invoke-RestMethod "$api/api/pagos/checkout" -Method Post -Headers $h -ContentType 'application/json' -Body $cuerpo
```

### 2.6 Envío normal, exprés, dirección y repartos

La tienda vende las 24 horas y el aviso al administrador llega siempre al instante. Al pagar, el cliente elige entre dos formas de envío, las dos gratis:

| Forma                                              | Cuándo se puede elegir           | Cuándo llega                                                                                |
| -------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------- |
| **Envío normal** (viene marcado)            | Siempre, las 24 horas             | La siguiente jornada desde las 08:00 (sábado o domingo → lunes)                            |
| **Servicio exprés** (se activa con un clic) | Lunes a sábado, de 09:00 a 15:00 | Hoy, en menos de 1 hora: 10 min de preparación + el camino más corto por calles (Dijkstra) |

- Fuera de horario el botón exprés sale apagado con «Fuera de horario». Si la casa queda a más de 1 hora (por ejemplo Chillogallo, ~68 min), sale «Muy lejos»; ahí llega con envío normal.
- Solo se entrega dentro de la ciudad: hasta 15 km en línea recta desde la tienda (Parque La Carolina), es decir, de Quitumbe a Carcelén.
- Si alguien activa exprés a las 14:59 y paga a las 15:01, el servidor rechaza la compra **antes de cobrar** y pide elegir normal. No le cambia el día a escondidas.
- La fecha la pone el servidor con la hora de Quito, nunca el navegador.
- Los repartidores salen de lunes a sábado, de 08:00 a 16:00. Fuera de esa hora el botón **Enviar** del admin está desactivado y el servidor también lo niega (`409`). Los pedidos se pueden preparar a cualquier hora. Para probar fuera de horario: `ENTREGAS_SIN_HORARIO=true` en el `.env` y `docker compose -f compose.yaml -f compose.dbeaver.yaml up -d sales` (quítalo al terminar).

**Ruta del repartidor (Dijkstra y orden óptimo):**

- La moto va siempre **por las calles reales de Quito**: nunca atraviesa manzanas ni va en línea recta. La red sale de **OpenStreetMap** (≈196 000 esquinas y 381 000 tramos de calle, archivo `services/sales/data/quito-calles.bin`).
- Cada tramo tiene su velocidad según el tipo de vía: avenidas principales 20 km/h (el máximo en la ciudad), secundarias 18, terciarias 15, calles de barrio 12. Se respetan los **sentidos únicos** y los redondeles.
- **Dijkstra** busca el camino más corto **en tiempo** entre dos puntos por esa red (tarda entre 15 y 45 ms). Por eso a veces da una vuelta: la calle directa puede ser de sentido contrario.
- **El orden de las casas** se elige probando todas las combinaciones (Held-Karp) con los tiempos de Dijkstra: gana la vuelta completa tienda → casas → tienda que menos tarda. Exacto hasta 8 paradas.
- Con el mismo Dijkstra se calculan el estimado del pago («llega en N min»), el camino que se dibuja en el mapa y la duración del recorrido en vivo.
- Para regenerar la red con calles nuevas: `node scripts/generar-red-calles.cjs --descargar` (baja Quito de OpenStreetMap; datos © colaboradores de OpenStreetMap, licencia ODbL).

Para verlo:

1. Como admin, en **Repartos → Preparados, por enviar**, marca 2 o más pedidos.
2. Debajo aparece **Ruta más corta**: el orden de entrega con la hora de llegada de cada uno, los km totales, cuándo vuelve a la tienda y un mapa con las paradas numeradas y el camino por calles (el regreso va punteado).
3. Elige el repartidor y pulsa **Enviar**. En **En la calle** se ve el mismo camino en vivo, con la moto avanzando parada por parada.
4. **Cada cliente ve toda la ruta del repartidor**: el camino completo por calles, las paradas numeradas en orden y la moto donde va ahora (aunque esté atendiendo a otro). Su casa aparece como 🏠 **Tu casa** y su tramo resaltado; las demás paradas salen solo con número («Otra entrega»), sin nombre ni dirección de nadie.

**Sumar pedidos a un repartidor que ya salió:**

1. Con Carlos en la calle, marca otro pedido preparado.
2. En **Repartidor** aparece «Carlos · en camino con N — se suma a su ruta». Al elegirlo, el plan muestra la **nueva ruta**: empieza donde va la moto (🛵), mantiene la parada a la que ya se dirige y reordena el resto junto con el nuevo (marcado «nuevo»).
3. Pulsa **Sumar a su ruta**. Al instante, sin recargar, todos los clientes de ese viaje ven la ruta actualizada en su mapa, y los que ya esperaban reciben el aviso «Ruta actualizada» con su nueva hora de llegada.
4. No se puede sumar si ya lleva el máximo de pedidos por viaje o si ya está volviendo a la tienda.

> Los pedidos con envío normal salen en la próxima jornada: hasta ese día no se pueden marcar. Para probar ya: `ENTREGAS_SIN_HORARIO=true` en el `.env` y `docker compose -f compose.yaml -f compose.dbeaver.yaml up -d sales`.

**Dirección exacta:**

1. Escribe la dirección (calle y barrio) y pulsa **Buscar esta dirección en el mapa** (o Enter). El buscador es Nominatim, de OpenStreetMap, el mismo proyecto que dibuja el mapa.
2. Elige tu lugar en la lista. Es una lista a propósito: «Chillogallo» también existe como calle en Calderón.
3. El mapa se acerca: toca la puerta exacta para ajustar el pin. Si tocas el mapa sin haber escrito nada, la dirección se completa sola.
4. Debajo del mapa se lee **Punto marcado: calle, barrio**. Si no coincide con lo que escribiste, corrige el pin.

**Comprobar en sales_db** que el punto guardado es el correcto:

```sql
SELECT pedido_id, direccion, destino_lat, destino_lng FROM entregas ORDER BY pedido_id DESC LIMIT 3;
```

Pega `destino_lat, destino_lng` (por ejemplo `-0.2797, -78.5578`) en el buscador de Google Maps: debe caer en la casa que se marcó.

**Comprobar el aviso del admin** (sales_db):

```sql
SELECT mensaje, creado_en FROM notificaciones ORDER BY id DESC LIMIT 3;
```

Exprés: «Por preparar, EXPRÉS, sale YA (prometido en N min)». Normal: «Por preparar, sale EL LUNES 28/12 desde las 08:00».

### 2.7 Mensajes con la tienda (las 24 horas)

Funciona como WhatsApp: un botón **Mensajes** flota en la esquina inferior derecha (encima de la bolsa) en cualquier página, a cualquier hora. Cada cliente tiene **una sola conversación** con la tienda, aunque no tenga pedidos. Nadie responde de forma automática: la tienda contesta cuando la lee (por ejemplo, al llegar a las 08:00).

1. **Cliente:** inicia sesión y pulsa **Mensajes** abajo a la derecha. Se abre el panel «Tienda Lunaria»; escribe y pulsa Enter (Shift+Enter hace un salto de línea).
2. **Admin:** en el panel aparece el mismo botón con el número de mensajes sin leer; la campana también avisa («Mensaje: Dario escribió…», o **Emergencia** si el texto dice urgente, accidente, robo…).
3. Al abrirlo se ve la lista de **Chats**: un cliente por fila, con su último mensaje, la hora y los sin leer en verde. Arriba se puede **buscar** por nombre.
4. Toca un chat para responder. Con **←** vuelves a la lista y eliges otro cliente: así se cambia de una conversación a otra.
5. **+ Nuevo chat** muestra todos los clientes (los que compraron y las cuentas de cliente) para escribirle primero a cualquiera.
6. Los mensajes llegan **sin recargar** (Socket.IO). Debajo de cada mensaje propio: ✓ = enviado, ✓✓ azul = visto.
7. También se abre desde: el botón **Escribir a la tienda** del seguimiento del pedido, el botón **Escribir** de cada parada en **Repartos → En la calle**, y el botón **Responder** de un aviso. En la URL se ve `?chat=…`: «atrás» lo cierra. En el celular el panel ocupa toda la pantalla.

Un cliente solo conversa con la tienda (no con otros clientes), para no exponer datos de nadie.

En la base:

```sql
-- sales_db
SELECT usuario_id, nombre_cliente, autor, texto, creado_en, leido_en FROM mensajes ORDER BY id;
SELECT id, tipo, cliente_id, mensaje, leida FROM notificaciones WHERE tipo IN ('mensaje_pedido', 'emergencia', 'mensaje_tienda') ORDER BY id DESC;
```

- `usuario_id` es el cliente de la conversación; `autor` dice quién escribió (`cliente` o `tienda`).
- `leido_en` vacío = todavía no lo vio el otro.
- Un cliente nunca ve la conversación de otro: la API responde 403.

### 2.8 Administración

Entra con el administrador en `/admin`. Las ventanas del panel y qué hace cada una están en [Arquitectura · frontend](ARQUITECTURA.md#frontend-tienda-y-panel-del-administrador).

- **Usuarios y roles**: crea una cuenta, cambia su rol o desactívala. Nadie puede cambiar su propio rol ni dejar la tienda sin administrador activo.
- **Pedidos**: cambia un pedido pendiente (con datos ficticios, el 1002) a «preparando» y luego cancela otro pedido pagado. El stock se devuelve y el pago pasa a «reembolsado».
- **Stock**: sube el stock de una variante; la tienda abierta en otra pestaña se actualiza sola.
- **Productos y Categorías**: crea, edita y elimina; una categoría con productos no se puede borrar.
- Un cliente no debe poder entrar a `/admin`.
- La tienda no muestra logs en ninguna pantalla, ni siquiera al administrador.

### 2.9 Consola de logs y logs desde PowerShell

Abre `http://localhost:5175` y entra con el administrador.

- Revisa indicadores, gráficas y registros. Pulsa un Request ID para ver la misma petición en Gateway, Sales y Catalog. Filtra por nivel `warn` para ver los pagos rechazados.
- Entra con un cliente: la consola responde «Esta consola es solo para administradores» y no abre el panel.
- `Invoke-WebRequest http://localhost:3000/api/logs` responde `404`: la API de la tienda no publica los logs.
- `docker compose stop observability`: la tienda sigue vendiendo y la consola muestra que el servicio no está disponible (`502`). Luego `docker compose start observability`.

**Consultar la API de logs** desde PowerShell, contra la consola (no contra el Gateway de la tienda):

```powershell
$api = 'http://localhost:5175'
$login = Invoke-RestMethod "$api/api/auth/login" -Method Post -ContentType 'application/json' -Body (@{ correo = 'admin@tienda.test'; password = Read-Host 'Contraseña de administrador' } | ConvertTo-Json)
$h = @{ Authorization = "Bearer $($login.token)" }
Invoke-RestMethod "$api/api/logs/resumen" -Headers $h
Invoke-RestMethod "$api/api/logs?nivel=warn&limite=20" -Headers $h
```

Cambia el correo por el de tu administrador si usas la opción A.

**Logs de los contenedores.** En un proyecto iniciado con Compose:

```powershell
docker compose logs --tail 100 api-gateway
docker compose logs --tail 100 auth catalog sales
docker compose logs -f sales
docker compose logs --tail 100 frontend admin-console api-gateway auth catalog sales observability auth-db catalog-db sales-db auth-redis catalog-redis logs-db
```

Presiona **Ctrl+C** para dejar de seguir el log en vivo. Si usas un nombre de proyecto explícito, conserva el mismo `-p` y los mismos archivos `-f` con los que lo arrancaste. Docker Desktop muestra la consola en **Containers → proyecto → contenedor → Logs**.

Para contar por nivel desde la consola:

```powershell
docker compose logs --no-log-prefix --tail 100 sales | node scripts/resumen-logs.cjs
```

Para consultar todos los archivos de un servicio, incluso tras detenerlo:

```powershell
$copiaLogs = Join-Path $env:TEMP ('tienda-sales-logs-' + [guid]::NewGuid().ToString('N'))
docker compose cp "sales:/app/logs/sales" $copiaLogs
node scripts/resumen-logs.cjs $copiaLogs
```

El resumen lee JSON por línea y acepta archivos comprimidos. Al recibir una carpeta cuenta los archivos `application-*`, que ya incluyen los errores. Para contar solo el archivo de errores, pasa su ruta directamente.

## 3. Caídas de servicios y bases

Se apaga **una cosa a la vez**. En cada caso: comprobar → apagar → mirar → encender → comprobar que volvió.

### 3.1 Se cae sales-db (ventas)

```powershell
curl.exe -s http://localhost:3000/health/ready      # antes: "status":"ready"
docker compose stop sales-db
curl.exe -s http://localhost:3000/health/ready      # ahora: sales no está listo
```

| Prueba en la tienda      | Resultado esperado                                                              |
| ------------------------ | ------------------------------------------------------------------------------- |
| Recargar la colección   | **Los productos se siguen viendo** (están en catalog-db), pero sin stock |
| Pagar algo               | Error claro y **no cobra** nada                                           |
| Abrir Mis pedidos        | Error controlado                                                                |
| Navegar, iniciar sesión | Funciona                                                                        |

```powershell
docker compose start sales-db
docker compose ps        # espera a que sales-db y sales digan (healthy)
curl.exe -s http://localhost:3000/health/ready      # vuelve "status":"ready"
```

El stock vuelve a mostrarse solo. No hace falta reiniciar Sales: se reconecta a su base.

### 3.2 Se cae catalog-db (catálogo)

Recarga la tienda justo antes, para que la lista esté en caché, y deja catalog-redis encendido. El paso a paso con `TTL` está en [Probar los tres Redis](#catalog-redis-la-copia-del-catálogo-dura-60-segundos).

```powershell
docker compose stop catalog-db
```

| Prueba en la tienda                      | Resultado esperado                                                                |
| ---------------------------------------- | --------------------------------------------------------------------------------- |
| Recargar la colección enseguida         | **Se sigue viendo** (con sus imágenes): sale de la caché de catalog-redis |
| Abrir un producto que no habías abierto | Error controlado (no estaba en caché)                                            |
| Esperar 1 minuto y recargar              | La colección ya no carga: la caché expiró                                      |
| Abrir Mis pedidos                        | **Funciona siempre**: los pedidos están en sales-db                        |

En catalog-redis puedes mostrar con `TTL catalog:productos:publicos` cuánto le queda a la caché.

```powershell
docker compose start catalog-db
```

### 3.3 Se cae auth-db (usuarios)

```powershell
docker compose stop auth-db
```

| Prueba en la tienda               | Resultado esperado                                          |
| --------------------------------- | ----------------------------------------------------------- |
| Navegar el catálogo              | Funciona (es público)                                      |
| Iniciar sesión                   | Error controlado                                            |
| Mis pedidos (con sesión abierta) | Se niega: no se puede confirmar que la sesión siga vigente |

```powershell
docker compose start auth-db
```

### 3.4 Se cae logs-db (MongoDB)

```powershell
docker compose stop logs-db
```

La tienda funciona igual. La consola de logs (:5175) dice que no hay logs disponibles. Haz algo en la tienda (por ejemplo, abre un producto) y anota la hora.

```powershell
docker compose start logs-db
```

En unos segundos, la consola muestra también lo que hiciste **mientras estaba apagada**: los servicios siguen escribiendo sus logs en archivos y Observability los carga al volver. No se pierde nada.

### 3.5 Se cae catalog-redis (caché)

Ten abierta una terminal con `docker compose logs -f catalog`.

```powershell
docker compose stop catalog-redis
curl.exe -s http://localhost:3000/health/ready
```

| Qué mirar         | Resultado esperado                                             |
| ------------------ | -------------------------------------------------------------- |
| `health/ready`   | Informa que a Catalog le falta su Redis (`503`)              |
| Recargar la tienda | **Todo se ve igual**: Catalog lee directo de catalog-db  |
| Logs de catalog    | Un aviso `dependency_unavailable` (lo registra una sola vez) |

```powershell
docker compose start catalog-redis
```

Recarga la tienda y, en catalog-redis, `KEYS *`: la caché se vuelve a llenar sola. En los logs aparece `dependency_ready`.

### 3.6 Se cae auth-redis (intentos de login)

```powershell
docker compose stop auth-redis
```

| Qué mirar                       | Resultado esperado                                                     |
| -------------------------------- | ---------------------------------------------------------------------- |
| `health/ready`                 | Informa que a Auth le falta su Redis (`503`)                         |
| Cerrar sesión y volver a entrar | **Funciona**: Auth cuenta los intentos en memoria mientras tanto |
| Fallar la contraseña 9 veces    | Igual se bloquea (el límite sigue activo, en memoria)                 |

```powershell
docker compose start auth-redis
```

### 3.7 Se cae event-bus (tiempo real)

Ten la ventana A en el seguimiento de un pedido y la ventana B en el panel del admin.

```powershell
docker compose stop event-bus
```

| Prueba                                 | Resultado esperado                                        |
| -------------------------------------- | --------------------------------------------------------- |
| `health/ready`                       | `ready`: la tienda sigue completa                       |
| Comprar, ver pedidos                   | Funciona                                                  |
| El admin cambia el estado de un pedido | Se guarda, pero la ventana A **no cambia sola**     |
| Recargar la ventana A                  | Ahora sí aparece el cambio (estaba guardado en sales-db) |

```powershell
docker compose start event-bus
```

En event-bus, `PUBSUB CHANNELS` vuelve a mostrar `tienda:tiempo-real`: Realtime se suscribió solo. Los cambios vuelven a llegar en vivo.

### 3.8 Se caen los servicios

```powershell
docker compose stop sales
# La tienda sigue mostrando productos con un aviso de stock no disponible; el pago responde con error sin cobrar.
docker compose start sales
```

| Se detiene        | Qué debe pasar                                                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `sales`         | Productos visibles con aviso de stock no disponible; pagar responde con error sin cobrar                                                 |
| `catalog`       | No se ven productos; pedidos, login y mensajes siguen                                                                                    |
| `auth`          | El catálogo sigue; `GET /api/auth/health` responde `502` o `504`, `/health/ready` responde `503` y las rutas privadas `503` |
| `realtime`      | La tienda sigue vendiendo; los avisos aparecen al recargar                                                                               |
| `observability` | La tienda sigue vendiendo; la consola de logs responde `502`                                                                           |

Vuelve a encender cada uno con `docker compose start <servicio>`. El script `scripts/prueba-funcional.ps1 -Desde 8 -Hasta 9` hace todas estas caídas (servicios y bases) de forma automática y comprueba cada resultado ([sección 4.1](#41-prueba-funcional-guiada)).

## 4. Pruebas automáticas

### 4.1 Prueba funcional guiada

Recorre todos los servicios y sus caídas, contra la tienda levantada:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/prueba-funcional.ps1
```

El script va por pasos numerados. En cada uno te dice qué se prueba y qué hacer en el navegador; cuando presionas Enter, comprueba en las bases y en la API que pasó lo correcto y lo marca como `OK` o `FALLO`. Usa dos ventanas: **A** normal para el cliente y **B** de incógnito para el administrador.

| Etapa | Qué se prueba                                                                                                              |
| ----- | --------------------------------------------------------------------------------------------------------------------------- |
| 1     | Los 15 contenedores, el Gateway, las bases, los Redis y la suscripción de Realtime al bus (automática)                    |
| 2     | Registro de clientes, login del admin, contraseñas con bcrypt y bloqueo por intentos en `auth-redis`                     |
| 3     | Productos, fotos, caché en `catalog-redis` y que `catalog-db` y `sales-db` tengan las mismas variantes               |
| 4     | Pago rechazado (sin pedido ni descuento) y pago aprobado (pedido, pago, stock y aviso en vivo al admin)                     |
| 5     | Preparar, enviar con repartidor, mensajes escritos por ustedes (chat flotante tipo WhatsApp) y entrega, todo en tiempo real |
| 6     | Cancelación: reembolso simulado y devolución del stock una sola vez                                                       |
| 7     | Logs: resumen, compras aprobadas y un mismo request ID en Gateway, Sales y Catalog                                          |
| 8     | Caídas de `sales`, `catalog`, `auth`, `realtime`, `observability`, `api-gateway` y `frontend`                |
| 9     | Caídas de `sales-db`, `catalog-db`, `auth-db`, `logs-db`, `catalog-redis`, `auth-redis` y `event-bus`        |

En las etapas 8 y 9 apaga un contenedor a la vez, comprueba que el resto siga funcionando, te pide probarlo en el navegador y lo vuelve a encender, aunque cortes el script con Ctrl+C.

```powershell
powershell -ExecutionPolicy Bypass -File scripts/prueba-funcional.ps1 -Desde 4            # seguir desde la etapa 4
powershell -ExecutionPolicy Bypass -File scripts/prueba-funcional.ps1 -Desde 8 -Hasta 9   # solo las caídas
powershell -ExecutionPolicy Bypass -File scripts/prueba-funcional.ps1 -SinPausas          # solo lo automático
```

Pide la contraseña del administrador una vez y no la guarda. El resultado queda en `logs/prueba-funcional-<fecha>.txt`.

### 4.2 Pruebas sin Docker

Usan simulaciones en memoria de PostgreSQL, Redis y MongoDB, así que no necesitan la tienda levantada. Cubren los contratos REST, el formato de errores, la disponibilidad, las transacciones de Sales, Socket.IO, permisos, usuarios, avisos, entregas, repartos y mensajes:

```powershell
node --test tests/realtime.test.cjs client/test/orderTracking.test.js client/test/apiError.test.js client/test/tarjeta.test.js scripts/test-api-gateway.cjs scripts/test-catalog-errors.cjs scripts/test-logging.cjs scripts/test-auth.cjs scripts/test-pagos.cjs scripts/test-observabilidad.cjs
node --test scripts/test-repartos.cjs scripts/test-entregas.cjs scripts/test-mensajes.cjs scripts/test-avisos.cjs scripts/test-permisos.cjs scripts/test-usuarios.cjs client/test/envio.test.js client/test/recorrido.test.js client/test/geocodificar.test.js client/test/permisos.test.js
npm.cmd test --prefix services/catalog
npm.cmd test --prefix services/observability
npm.cmd test --prefix services/realtime
npm.cmd run lint --prefix client
npm.cmd run build --prefix client
npm.cmd test --prefix admin-console
npm.cmd run lint --prefix admin-console
npm.cmd run build --prefix admin-console
```

Resultado esperado:

- **Primera línea:** 51 pruebas aprobadas, salvo un caso de `test-auth` que ya fallaba antes: «Google crea la cuenta…» responde 500 en vez de 401.
- **Segunda línea:** 41 aprobadas, 0 fallidas (repartos, entregas, mensajes, avisos, permisos y usuarios).
- `services/catalog`: 5 (caché con Redis simulado). `services/observability`: 15 (ingesta a MongoDB simulado) y 1 omitida, la prueba contra un MongoDB real ([sección 4.3](#43-prueba-contra-el-mongodb-real)). `services/realtime`: entrega de eventos con un bus en memoria. `admin-console`: 2 (la consola solo acepta sesiones de administrador vigentes). Todas con 0 fallidas.

`scripts/test-api-gateway.cjs` comprueba además que el Gateway responde `404` en `/api/logs`. Para que la suite no escriba logs en las carpetas del proyecto, puedes enviarlos a una carpeta temporal:

```powershell
$env:LOG_DIR = Join-Path $env:TEMP ('tienda-regresion-logs-' + [guid]::NewGuid().ToString('N'))
node --test tests/realtime.test.cjs client/test/orderTracking.test.js client/test/apiError.test.js client/test/tarjeta.test.js scripts/test-api-gateway.cjs scripts/test-catalog-errors.cjs scripts/test-logging.cjs scripts/test-auth.cjs scripts/test-pagos.cjs scripts/test-observabilidad.cjs
Remove-Item Env:LOG_DIR
```

### 4.3 Prueba contra el MongoDB real

La prueba de equivalencia archivos ↔ MongoDB solo corre si defines `MONGO_TEST_URL`. Con la tienda levantada con `compose.dbeaver.yaml` (reemplaza `<LOGS_DB_PASSWORD>` por la de tu `.env`):

```powershell
$env:MONGO_TEST_URL = 'mongodb://logs_user:<LOGS_DB_PASSWORD>@localhost:27018/?authSource=admin'
npm.cmd test --prefix services/observability
```

Usa una base temporal y la borra al terminar: no toca la colección `logs` de la tienda.

### 4.4 Pruebas de punta a punta

Usan la tienda levantada con datos ficticios ([opción B](CONEXIONES.md#opción-b-datos-ficticios-proyecto-de-prueba)) y crean productos y pedidos de prueba. Recorren login, producto, checkout aprobado, rechazado, repetido e idempotente, último stock, cancelación con reembolso, permisos y observabilidad (login y consultas en la consola real).

```powershell
$env:ADMIN_CORREO = 'admin@tienda.test'
$env:ADMIN_PASSWORD = Read-Host 'Contraseña del administrador de prueba'
node scripts/e2e-docker.mjs
$env:E2E_API = 'http://localhost:3000/api'
$env:E2E_ADMIN_CORREO = $env:ADMIN_CORREO
$env:E2E_ADMIN_PASSWORD = $env:ADMIN_PASSWORD
node scripts/e2e-seguridad.mjs
node scripts/e2e-roles.mjs
```

Resultado esperado de `e2e-docker.mjs`: 16 aprobadas, 0 fallidas. Usa la consola en `http://localhost:5175` para los logs (cámbiala con `$env:CONSOLA_URL`).

Si la base no tiene administrador, créalo antes (cambia `<nueva>` por una clave de prueba):

```powershell
docker compose exec -e ADMIN_CORREO=admin@tienda.test -e ADMIN_PASSWORD=<nueva> -e ADMIN_NOMBRE=Admin auth node scripts/crear-admin.cjs
```

**Postman:** importa `docs/postman/Tienda-Seguridad.postman_collection.json`. Ejecuta primero «Login admin» y «Registro cliente»: los tokens se guardan solos en variables de la colección.

### 4.5 Tolerancia a fallos en un proyecto aislado

Para probar caídas de forma automática sin tocar la tienda del equipo, levanta un proyecto aislado con nombre `tienda-verificacion-local`. Usa un override local de Compose que publique el Gateway en `127.0.0.1:3100:3000`, el frontend en `127.0.0.1:5174:5173` y la consola de administración en `127.0.0.1:5176:5175` con `ports: !override`. Antes de compilar el frontend, asigna `VITE_API_URL=http://localhost:3100` en PowerShell. Conserva el mismo nombre de proyecto al cargar los datos y al consultar los logs.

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

`scripts/e2e-fallos.mjs` valida que el proyecto tenga el prefijo `tienda-verificacion-` y el puerto publicado antes de detener un servicio. Detiene Sales, Catalog, Auth y Observability por separado y los vuelve a iniciar. Con Observability detenido comprueba que la tienda sigue disponible y que la consola de logs responde `502` y se recupera al reiniciarlo. Comprueba la recuperación de un alta de stock que sobrevive a un reinicio de Catalog, la disponibilidad de las lecturas independientes y el rechazo controlado de las operaciones que necesitan el destino detenido. `scripts/verify-websockets.mjs` comprueba los WebSockets.

### 4.6 Contrato de errores en un proyecto aparte

Para probar los códigos HTTP desde Postman o PowerShell, usa un proyecto separado con datos de prueba y puertos distintos de los de la tienda. Suite rápida sin Docker:

```powershell
node --test tests/realtime.test.cjs client/test/orderTracking.test.js client/test/apiError.test.js scripts/test-api-gateway.cjs scripts/test-catalog-errors.cjs
```

Proyecto aparte con contraseñas aleatorias y puertos 13000, 15173 y 15175:

```powershell
$proyectoErrores = 'tienda-errores-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
$tmpErrores = Join-Path $env:TEMP $proyectoErrores
New-Item -ItemType Directory -Path $tmpErrores | Out-Null
$envErrores = Join-Path $tmpErrores 'test.env'
$overrideErrores = Join-Path $tmpErrores 'ports.yaml'
@'
services:
  frontend:
    ports: !override ["127.0.0.1:15173:5173"]
  api-gateway:
    ports: !override ["127.0.0.1:13000:3000"]
  admin-console:
    ports: !override ["127.0.0.1:15175:5175"]
'@ | Set-Content -Encoding ascii -LiteralPath $overrideErrores
@(
    ('AUTH_DB_PASSWORD=' + [guid]::NewGuid().ToString('N')),
    ('CATALOG_DB_PASSWORD=' + [guid]::NewGuid().ToString('N')),
    ('SALES_DB_PASSWORD=' + [guid]::NewGuid().ToString('N')),
    ('AUTH_REDIS_PASSWORD=' + [guid]::NewGuid().ToString('N')),
    ('CATALOG_REDIS_PASSWORD=' + [guid]::NewGuid().ToString('N')),
    ('LOGS_DB_PASSWORD=' + [guid]::NewGuid().ToString('N')),
    ('INTERNAL_TOKEN=' + [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')),
    ('JWT_SECRET=' + [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N'))
) | Set-Content -Encoding ascii -LiteralPath $envErrores
$composeErrores = @('compose', '--env-file', $envErrores, '-p', $proyectoErrores, '-f', 'compose.yaml', '-f', $overrideErrores)
docker @composeErrores up -d --build --wait
$apiErrores = 'http://localhost:13000'
curl.exe -i "$apiErrores/api/no-existe"
curl.exe -i "$apiErrores/api/inventario/producto/no-valido"
```

En Postman usa `http://localhost:13000` como URL base. Para `POST /api/productos` selecciona **Body → raw → JSON** y envía este cuerpo contra el proyecto de prueba recién creado. Debe responder `400`.

```json
{
  "categoria_id": 1,
  "nombre": "Prenda de prueba",
  "precio": 20,
  "variantes": [
    { "talla": "M", "color": "ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWXYZ", "stock": 1 }
  ]
}
```

Tras detener Auth en ese mismo proyecto, `GET /api/auth/health` puede devolver `502` si se rechaza la conexión o `504` si se agota la espera al localizar o conectar el destino. `GET /health/ready` debe devolver `503` y `GET /api/productos` debe seguir en `200`. Los casos `500` y `504` también se fuerzan con dobles de prueba en la suite.

```powershell
docker @composeErrores stop auth
curl.exe -i "$apiErrores/api/auth/health"
curl.exe -i "$apiErrores/health/ready"
curl.exe -i "$apiErrores/api/productos"
docker @composeErrores stop
```

Para consultar los logs de ese proyecto, conserva el mismo `-p` y los mismos `-f`.

## 5. Resumen

| Se cae            | Sigue funcionando                       | Deja de funcionar                         | Al encenderlo                           |
| ----------------- | --------------------------------------- | ----------------------------------------- | --------------------------------------- |
| `sales-db`      | Catálogo (sin stock), login            | Comprar, ver pedidos                      | Vuelve solo                             |
| `catalog-db`    | Lista en caché (1 min), pedidos, login | Productos fuera de caché                 | Vuelve solo                             |
| `auth-db`       | Catálogo                               | Iniciar sesión, rutas privadas           | Vuelve solo                             |
| `logs-db`       | Toda la tienda                          | Consultar logs                            | Recupera también los logs de la caída |
| `catalog-redis` | Toda la tienda (lee de PostgreSQL)      | Nada; solo va un poco más lento          | La caché se vuelve a llenar            |
| `auth-redis`    | Toda la tienda (intentos en memoria)    | Nada                                      | Vuelve a contar en Redis                |
| `event-bus`     | Toda la tienda                          | Los avisos en vivo (aparecen al recargar) | Realtime se vuelve a suscribir          |

Cada base es de un solo servicio: si una cae, solo se afecta lo que depende de ella y el resto sigue atendiendo. Ningún error cobra de más ni descuenta stock a medias, porque cada compra es una transacción: se guarda completa o no se guarda.

El script `scripts/prueba-funcional.ps1 -Desde 9 -Hasta 9` hace todas estas caídas de forma automática y comprueba cada resultado.
