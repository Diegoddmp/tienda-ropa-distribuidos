# Pruebas manuales: plan paso a paso, bases y caídas de servicios

Guía para demostrar a mano todo el sistema: primero el **plan de pruebas** en orden (qué hacer, qué debe pasar y dónde se comprueba), después **cómo funciona por dentro** y al final el detalle de cada base y de cada caída. Para hacerlo de forma guiada y automática está `scripts/prueba-funcional.ps1` (ver [Guía rápida](GUIA_RAPIDA.md#8-pruebas-para-mostrar)). Cómo conectarse a cada base: [Conexiones y pruebas](CONEXIONES_Y_PRUEBAS.md).

Todos los comandos se escriben en **PowerShell**, desde la carpeta `tienda-ropa-distribuidos`.

> Las contraseñas no están en este documento. Las de las bases están en el archivo `.env` (no se sube a GitHub); las de las cuentas las conoce quien las creó.

## Plan de pruebas paso a paso

### Cuándo hacerlo

Los repartidores salen **de lunes a sábado, de 08:00 a 16:00** (hora de Quito). El servicio exprés se puede pedir de **09:00 a 15:00**. Las compras y los mensajes funcionan **a cualquier hora**, pero un pedido solo se puede enviar con el repartidor dentro de la jornada. Por eso el plan completo se hace un **día laborable entre 09:00 y 15:00**: así se prueba también el exprés.

- **Domingo no salen repartos.** Si se prueba en domingo o de noche, se activa el modo demostración: `ENTREGAS_SIN_HORARIO=true` en el `.env` y `docker compose -f compose.yaml -f compose.dbeaver.yaml up -d sales`. Al terminar se quita esa línea y se repite el comando.
- En el mapa la moto va **5 veces más rápido** que en la realidad (`REPARTO_ACELERACION=5`): un tramo de 15 minutos se recorre en unos 3. Los tiempos que se muestran al cliente son los reales.

### Antes de empezar (5 minutos)

```powershell
docker compose -f compose.yaml -f compose.dbeaver.yaml up -d --wait
docker compose ps                                  # 15 contenedores "healthy"
curl.exe -s http://localhost:3000/health/ready     # {"status":"ready",...}
```

Abre estas ventanas. Cada pestaña guarda su propia sesión, así que en el mismo navegador puede haber un cliente distinto por pestaña:

| Ventana | Quién | Dirección |
| ------- | ----- | --------- |
| A | Cliente 1 (Dario) | http://localhost:5173 |
| B | Cliente 2 (Xavier), otra pestaña | http://localhost:5173 |
| C | Administrador, en incógnito | http://localhost:5173/admin |
| D | Consola de logs (administrador) | http://localhost:5175 |
| DBeaver / Compass | Las bases | Ver [Conexiones](CONEXIONES_Y_PRUEBAS.md#3-conectarse-a-las-bases) |

### Las pruebas, en orden

Marca cada casilla al comprobarla.

| # | Qué haces | Dónde | Qué debe pasar | Dónde se comprueba |
| - | --------- | ----- | -------------- | ------------------ |
| 1 | Inicia sesión con una contraseña mal escrita 3 veces | A | «Correo o contraseña incorrectos» | `auth-redis`: `GET auth:login:cuenta:<correo>` sube (sección 4.2) |
| 2 | Inicia sesión bien con Dario; en B con Xavier; en C con el administrador | A, B, C | Cada uno entra con su rol; el cliente no puede abrir `/admin` | `auth_db`: `SELECT id, correo, rol FROM usuarios;` |
| 3 | Navega el catálogo y filtra por Mujer / Hombre / Niños | A | Se ven las prendas con foto y stock | `catalog-redis`: `KEYS catalog:*` (la caché se llena) |
| 4 | Dario agrega 2 prendas a la bolsa | A | La bolsa flotante de abajo muestra miniaturas, cantidad y total | — |
| 5 | Pagar: busca una dirección del **norte** (ej. «Av. 6 de Diciembre y Naciones Unidas»), elige el resultado, ajusta el pin, deja **Envío normal** y paga con 4242 4242 4242 4242 | A | Comprobante; el pedido sale «el próximo día laborable» | `sales_db`: `pedidos`, `pagos` (solo marca y 4 dígitos), `entregas` |
| 6 | Xavier compra con una dirección del **centro** (ej. «Plaza Grande») y marca **Servicio exprés** | B | Exprés solo si llega en menos de 1 hora y es de 09:00 a 15:00; si no, la opción aparece desactivada con el motivo | `entregas.tipo_envio = 'hoy'` |
| 7 | Mira la campana del administrador | C | «Por preparar…» de cada compra, al instante | `sales_db`: `notificaciones` |
| 8 | En **Por preparar**, marca las dos compras como preparadas | C | Pasan a **Repartos**; cada cliente recibe «Pedido preparado» | `historial_estado_pedido` |
| 9 | En **Repartos**, marca los dos pedidos | C | Aparece **Ruta más corta**: orden de entrega, minutos de llegada, km y regreso, con el mapa por calles | — |
| 10 | Elige a **Carlos** y pulsa **Enviar 2 pedidos** | C | Los dos pedidos pasan a «en camino»; cada cliente recibe «Va en camino» | `viajes`, `entregas.viaje_id` y `orden` |
| 11 | Abre **Mis pedidos → seguimiento** en A y en B | A, B | Los dos ven **el mismo viaje completo**: la moto 🛵 por las calles, las 2 paradas en orden, su casa como 🏠 «Tu casa» y el regreso punteado a la tienda. La lista «Ruta del repartidor» termina en «Regresa a la tienda» | — |
| 12 | Dario hace una **tercera compra**; el admin la prepara y en Repartos elige «Carlos · en camino con 2 — se suma a su ruta» | A, C | La vista previa empieza donde va la moto; al pulsar **Sumar a su ruta**, A y B ven la ruta nueva **sin recargar** y el que ya esperaba recibe «Ruta actualizada» | `entregas.orden` cambia |
| 13 | Dario pulsa el botón flotante **Mensajes** y escribe a la tienda | A | El mensaje sale con ✓ | `sales_db`: `mensajes` |
| 14 | El admin abre **Mensajes**, toca el chat de Dario y responde; con ← cambia al chat de Xavier; prueba **+ Nuevo chat** | C | La respuesta aparece en A sin recargar; al verla, el admin ve ✓✓ azul | `mensajes.leido_en` |
| 15 | Escribe «es urgente» como cliente | A o B | En la campana del admin llega como **Emergencia** | `notificaciones.tipo = 'emergencia'` |
| 16 | Cuando el repartidor llega a la primera casa, ese cliente pulsa **Ya lo recibí** | A o B | El repartidor sigue a la siguiente parada desde donde está; el otro cliente recibe «Tu entrega es la siguiente» | `pedidos.estado = 'entregado'` |
| 17 | El segundo cliente no confirma | — | A los 2 minutos de llegar se da por recibido solo; Carlos regresa a la tienda y llega «Repartidor disponible» | `viajes.estado`: `regresando` → `terminado` |
| 18 | Abre la consola de logs y busca el Request ID de un pago | D | Se ve la misma petición en Gateway y Sales | MongoDB `observability.logs` (Compass) |
| 19 | Apaga y enciende cada base y cada Redis | Terminal | Lo que debe pasar en cada caso está en las secciones 5 y 6 | Tabla de la sección 7 |

Si algo no sale como dice la columna «Qué debe pasar», anota el paso y revisa `docker compose logs --tail 50 sales` (o `auth`, `catalog`, `realtime`).

> Los pedidos #2 y #3 que ya existen tienen el pin cerca de La Carolina, porque se hicieron antes de corregir la búsqueda de direcciones. Se pueden enviar igual (salen el lunes 28/12), pero para ver una ruta clara conviene usar las compras nuevas de los pasos 5 y 6.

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
9. **Logs.** Cada servicio escribe sus logs en archivos; Observability los copia a MongoDB y la consola de la ventana D los muestra. Un mismo Request ID sigue a una petición por todos los servicios.

**Si algo se cae:** cada base es de un solo servicio, así que solo deja de funcionar lo que depende de ella (tabla de la sección 7). Los Redis no son imprescindibles: sin `catalog-redis` se lee de PostgreSQL, sin `auth-redis` los intentos se cuentan en memoria y sin `event-bus` los cambios aparecen al recargar.

## 0. Preparación

| Qué              | Dónde                                                  |
| ---------------- | ------------------------------------------------------ |
| Ventana A        | Navegador normal: la tienda con un cliente, http://localhost:5173 |
| Ventana B        | Navegador en incógnito: el administrador, http://localhost:5173/admin |
| Consola de logs  | http://localhost:5175 (solo administradores)           |
| Terminales       | Una para comandos y otra por cada base o Redis que quieras mirar |

Para ver en cualquier momento si el sistema está completo:

```powershell
curl.exe -s http://localhost:3000/health/ready
docker compose ps
```

`health/ready` responde `{"status":"ready",...}` cuando Auth, Catalog y Sales están listos (con sus bases y sus Redis). Si falta algo, dice cuál.

> Las contraseñas de las bases están en el archivo `.env` de la raíz del proyecto (no se sube a GitHub). Para verlas: `Select-String -Path .env -Pattern 'PASSWORD'`. Los comandos de esta guía no las necesitan: las toman del propio contenedor.

### 0.1 Cómo usar las terminales sin perderse

Lo cómodo es dividir la terminal de VS Code en 3 (botón **Dividir terminal**) y abrir una base en cada una:

```powershell
docker compose exec auth-db    psql -U auth_user    -d auth_db
docker compose exec catalog-db psql -U catalog_user -d catalog_db
docker compose exec sales-db   psql -U sales_user   -d sales_db
```

**Mira siempre el inicio de la línea** para saber en qué base estás. Cada base solo tiene sus propias tablas:

| Si dice...     | Estás en... | Ahí van las consultas de...                                                         |
| -------------- | ----------- | ----------------------------------------------------------------------------------- |
| `auth_db=#`    | Usuarios    | `usuarios`, `roles`                                                                 |
| `catalog_db=#` | Catálogo    | `productos`, `variantes_producto`, `categorias`                                     |
| `sales_db=#`   | Ventas      | `pedidos`, `detalle_pedido`, `pagos`, `inventario`, `movimientos_inventario`, `entregas`, `viajes`, `repartidores`, `mensajes`, `notificaciones`, `historial_estado_pedido` |

Errores típicos y qué significan:

| Ves                                        | Qué pasó                                                     | Qué hacer                                       |
| ------------------------------------------ | ------------------------------------------------------------ | ----------------------------------------------- |
| El prompt cambia a `auth_db-#` (con `-`)   | La consulta no terminó: falta el `;`                         | Escribe `;` y presiona **Enter**                |
| `syntax error at or near "SELECT"`         | Se juntaron dos consultas porque a la primera le faltó el `;` | Vuelve a escribir solo la consulta que querías |
| `relation "productos" does not exist`      | Escribiste la consulta en la base equivocada                 | Usa la terminal de la base correcta (tabla de arriba). Este error demuestra que cada servicio tiene su base separada |
| Abajo aparece `:` y no vuelve el prompt    | El resultado no cabe en la pantalla                          | Presiona **q**                                  |
| DBeaver o Compass: `Connection refused`    | Docker se levantó sin `compose.dbeaver.yaml` y las bases no tienen puerto | `docker compose -f compose.yaml -f compose.dbeaver.yaml up -d --wait` y reconecta (clic derecho → **Reconectar**) |

## 1. Las bases PostgreSQL

Cada servicio tiene **su propia base**, en su propio contenedor:

| Contenedor   | Base         | Usuario        | Guarda                                                         |
| ------------ | ------------ | -------------- | -------------------------------------------------------------- |
| `auth-db`    | `auth_db`    | `auth_user`    | Usuarios, roles, direcciones, auditoría, sesiones cerradas     |
| `catalog-db` | `catalog_db` | `catalog_user` | Categorías, productos, variantes (talla y color). **No el stock** |
| `sales-db`   | `sales_db`   | `sales_user`   | Stock, pedidos, pagos, avisos, entregas, repartidores, mensajes |

### Entrar desde la terminal

```powershell
docker compose exec auth-db    psql -U auth_user    -d auth_db
docker compose exec catalog-db psql -U catalog_user -d catalog_db
docker compose exec sales-db   psql -U sales_user   -d sales_db
```

Aparece el prompt `auth_db=#`. Ahí se escribe SQL (cada consulta termina en `;`). `\dt` lista las tablas y `\q` sale.

> Escribe el SQL **dentro** de esa consola. Si lo pasas desde PowerShell con `sh -c "..."`, Windows PowerShell 5.1 borra las comillas y la consulta llega vacía.

### Entrar con DBeaver

Las bases no tienen puertos abiertos hacia Windows. Para abrirlos solo en tu PC (`127.0.0.1`), sin perder datos:

```powershell
docker compose -f compose.yaml -f compose.dbeaver.yaml up -d --wait
```

Para que el `docker compose up -d` de siempre los deje abiertos, agrega al `.env`: `COMPOSE_FILE=compose.yaml;compose.dbeaver.yaml`.

En DBeaver: **Base de datos → Nueva conexión → PostgreSQL**, una por base:

| Conexión | Host        | Puerto | Base de datos | Usuario        | Contraseña (`.env`)   |
| -------- | ----------- | ------ | ------------- | -------------- | --------------------- |
| Usuarios | `localhost` | 5433   | `auth_db`     | `auth_user`    | `AUTH_DB_PASSWORD`    |
| Catálogo | `localhost` | 5434   | `catalog_db`  | `catalog_user` | `CATALOG_DB_PASSWORD` |
| Ventas   | `localhost` | 5435   | `sales_db`    | `sales_user`   | `SALES_DB_PASSWORD`   |

Para ver una tabla: **conexión → `public` → Tablas → doble clic → pestaña Datos**. Presiona **F5** después de cada acción en la tienda para ver lo nuevo.

> Si otro contenedor usa el puerto 5435 (por ejemplo `postgres_taller`), detenlo antes con `docker stop postgres_taller`.

### Consultas para mostrar qué se guarda

**auth_db (usuarios):**

```sql
SELECT u.id, u.nombre, u.correo, r.nombre AS rol, u.activo, u.password_hash
FROM usuarios u JOIN roles r ON r.id = u.rol_id ORDER BY u.id;
SELECT * FROM roles;
SELECT accion, entidad, entidad_id, creado_en FROM auditoria_eventos ORDER BY id DESC LIMIT 10;
```

La contraseña nunca se guarda tal cual: solo su hash bcrypt (`$2b$10$...`).

**catalog_db (productos):**

```sql
SELECT publico, COUNT(*) FROM productos GROUP BY publico;
SELECT id, nombre, precio, imagen_url FROM productos ORDER BY id LIMIT 10;
SELECT id, producto_id, talla, color FROM variantes_producto WHERE producto_id = 1;
```

**sales_db (stock, pedidos y pagos):**

```sql
SELECT variante_id, producto_id, stock FROM inventario ORDER BY variante_id LIMIT 10;
SELECT id, nombre_cliente, total, estado, fecha_pedido FROM pedidos ORDER BY id;
SELECT referencia, pedido_id, estado, monto, marca, ultimos4 FROM pagos ORDER BY id;
SELECT pedido_id, estado_anterior, estado_nuevo, fecha_cambio FROM historial_estado_pedido ORDER BY id;
SELECT usuario_id, nombre_cliente, autor, texto, creado_en, leido_en FROM mensajes ORDER BY id;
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

## 2. La base de logs (MongoDB)

Terminal:

```powershell
docker compose exec logs-db sh -c 'mongosh -u $MONGO_INITDB_ROOT_USERNAME -p $MONGO_INITDB_ROOT_PASSWORD --authenticationDatabase admin observability'
```

Dentro: `db.logs.countDocuments()`, `db.logs.find({ event: "payment_approved" }).limit(3)` y `exit` para salir.

### MongoDB Compass, paso a paso

Mongo **no se abre en DBeaver gratis**: se usa MongoDB Compass (gratis, de mongodb.com/products/compass). Necesita el puerto 27018, que se abre con `compose.dbeaver.yaml` (igual que las bases PostgreSQL). Las conexiones `localhost:27017` o `27020` que ya tengas son de otros proyectos.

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

| Error en Compass          | Causa                                           | Solución                                                     |
| ------------------------- | ----------------------------------------------- | ------------------------------------------------------------ |
| `Authentication failed`   | La contraseña quedó mal copiada (un espacio, una letra o el texto `LOGS_DB_PASSWORD=`) | Repite el paso 1 y pega de nuevo                            |
| `connect ECONNREFUSED`    | No está abierto el puerto 27018                 | `docker compose -f compose.yaml -f compose.dbeaver.yaml up -d --wait` |

**Filtros útiles** (barra **Filter** y **Find**):

| Filtro                               | Muestra                                    |
| ------------------------------------ | ------------------------------------------ |
| `{ "service": "auth" }`              | Todo lo que hizo Auth                      |
| `{ "event": "login_failed" }`        | Intentos de inicio de sesión fallidos      |
| `{ "event": "login_succeeded" }`     | Inicios de sesión correctos                |
| `{ "status": 429 }`                  | Intentos bloqueados por demasiados errores |
| `{ "event": "payment_approved" }`    | Compras aprobadas                          |
| `{ "event": "payment_rejected" }`    | Pagos rechazados                           |
| `{ "service": "catalog" }`           | Lo que hizo el catálogo                    |
| `{ "level": "error" }`               | Errores                                    |

Se llena sola con todo lo que pasa en la tienda, con unos 5 segundos de retraso.

## 3. Los tres Redis

No se abren en DBeaver (la versión gratuita no los soporta) y no tienen puerto hacia Windows: se entra por la terminal. Lo cómodo es una terminal por Redis, lado a lado.

```powershell
docker compose exec auth-redis    sh -c 'redis-cli -a $REDIS_PASSWORD --no-auth-warning'
docker compose exec catalog-redis sh -c 'redis-cli -a $REDIS_PASSWORD --no-auth-warning'
docker compose exec event-bus     sh -c 'redis-cli -a $REDIS_PASSWORD --no-auth-warning'
```

Aparece el prompt `127.0.0.1:6379>`. `PING` responde `PONG`. Para salir: `exit`.

### auth-redis: intentos fallidos de inicio de sesión

Cada intento de login suma 1 a dos contadores que se borran solos a los 60 segundos: uno por **cuenta** (máximo 8) y otro por **IP** (máximo 30). Al pasar el máximo, la tienda responde «Demasiados intentos de inicio de sesión».

1. `KEYS *`: normalmente vacío (`(empty array)`).
2. En la tienda, intenta entrar con un cliente y una contraseña **mal escrita** 2 o 3 veces.
3. `KEYS *`: aparecen `auth:login:cuenta:<correo>` y `auth:login:ip:<ip>`.
4. `GET auth:login:cuenta:<correo>`: el número de intentos, por ejemplo `"3"`.
5. `TTL auth:login:cuenta:<correo>`: los segundos que faltan para que se borre (de 60 hacia abajo). Al llegar a 0, `KEYS *` vuelve a salir vacío.
6. Para ver el bloqueo, haz **9 intentos fallidos en menos de 60 segundos** (la ventana empieza en el primer intento y no se alarga). Del 1 al 8 sale «Correo o contraseña incorrectos»; **el 9.º** responde «Demasiados intentos de inicio de sesión». Si vas lento, el contador expira a los 60 s y empieza de cero (`KEYS *` vuelve a salir vacío).
7. Mientras está bloqueada, **ni la contraseña correcta entra**. Al llegar `TTL` a 0 se desbloquea sola.

### catalog-redis: caché de productos

Guarda por 60 segundos una copia de las consultas públicas más pedidas. Si no está, Catalog la lee de PostgreSQL y la vuelve a guardar (*cache-aside*).

1. Recarga la tienda y escribe `KEYS *`: aparecen `catalog:productos:publicos` y `catalog:categorias:lista`.
2. `TTL catalog:productos:publicos`: baja de 60 a 0.
3. `GET catalog:productos:publicos`: el JSON con los productos.
4. Espera un minuto y repite `KEYS *`: la clave desapareció. Recarga la tienda y vuelve a aparecer.
5. Abre el detalle de un producto: aparece `catalog:productos:detalle:<id>`.

### event-bus: el bus de eventos del tiempo real

No guarda nada (por eso `KEYS *` siempre está vacío): solo transporta mensajes de Sales a Realtime.

1. `PUBSUB CHANNELS`: muestra `tienda:tiempo-real`, señal de que Realtime está escuchando.
2. `SUBSCRIBE tienda:tiempo-real`: la terminal se queda escuchando.
3. En la tienda compra algo, o como admin cambia el estado de un pedido.
4. En la terminal aparece al instante el mensaje (`order:new`, `order:status`, `notice:new`...). Es el mismo que después llega al navegador por WebSocket.
5. Ctrl+C para dejar de escuchar.

## 4. Ver cómo se llenan las bases

Deja abiertas las bases (terminal o DBeaver) y, después de cada acción, repite la consulta o presiona F5:

| Haces en la tienda                                   | Mira en                                              | Verás                                                  |
| ---------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------ |
| Creas una cuenta                                     | auth_db → `usuarios`                                 | La cuenta nueva, rol cliente, contraseña cifrada       |
| Fallas la contraseña                                 | auth-redis → `KEYS *`                                | Los contadores `auth:login:...`                        |
| Recorres el catálogo                                 | catalog-redis → `KEYS *`                             | La caché de productos                                  |
| Pagas con `4000 0000 0000 9995` (rechazada)          | sales_db → `pagos`                                   | Un pago `rechazado`; `pedidos` no cambia               |
| Pagas con `4242 4242 4242 4242` (aprobada)           | sales_db → `pedidos`, `pagos`, `inventario`; event-bus con `SUBSCRIBE` | Pedido nuevo, pago `aprobado`, una unidad menos y el mensaje `order:new` |
| El admin prepara y envía el pedido                   | sales_db → `historial_estado_pedido`, `entregas`     | Cada cambio de estado con su hora y el repartidor      |
| Se escriben en Mensajes                              | sales_db → `mensajes` (una conversación por cliente) | El texto exacto que escribieron                        |
| Cancelas una compra                                  | sales_db → `pagos`, `movimientos_inventario`         | Pago `reembolsado` y el stock devuelto                 |
| Cualquier acción                                     | logs-db → `logs` (o la consola en :5175)             | Un registro por cada paso, con su request ID           |

## 4.1 Compras con dos clientes (y la última unidad)

**Ventanas:** cada una con su propia sesión.

| Ventana          | Dirección                          | Quién                |
| ---------------- | ---------------------------------- | -------------------- |
| A (normal)       | http://localhost:5173              | Cliente 1            |
| B (incógnito)    | http://localhost:5173              | Cliente 2            |
| C (normal)       | http://127.0.0.1:5173/admin        | Administrador        |

`localhost` y `127.0.0.1` son sesiones distintas para el navegador: así el admin no reemplaza la sesión del cliente 1.

**Terminales:** T1 con `docker compose exec sales-db psql -U sales_user -d sales_db` y T2 con el event-bus escuchando (`SUBSCRIBE tienda:tiempo-real`, ver sección 3).

**Foto del estado** (en T1, repítela después de cada paso):

```sql
SELECT (SELECT COUNT(*) FROM pedidos) AS pedidos,
       (SELECT COUNT(*) FROM pagos) AS pagos,
       (SELECT SUM(stock) FROM inventario) AS stock_total;
```

| Paso | Haces | Compruebas en T1 / T2 |
| ---- | ----- | --------------------- |
| 1 | Cliente 1 paga con `4000 0000 0000 9995` | `SELECT id, usuario_id, estado, monto, motivo FROM pagos ORDER BY id;` → pago `rechazado`; pedidos y stock no cambian |
| 2 | Cliente 1 paga con `4242 4242 4242 4242` | Pedido nuevo, pago `aprobado` con monto = total, `movimientos_inventario` con stock antes y después; en T2 `order:new` e `inventory:update`; en C la compra aparece sola |
| 3 | Cliente 2 compra con `5555 5555 5555 4444` | Segundo pedido con otro `usuario_id`. En sales-db solo está el número del usuario: su correo está en auth-db (`SELECT id, correo FROM usuarios;`). Cada servicio tiene su base y no hay JOIN entre bases |
| 4 | **Los dos compran la última unidad a la vez** (ver abajo) | El stock queda en 0, nunca en -1; un solo pago aprobado |
| 5 | El cliente 2 abre la dirección del seguimiento de un pedido del cliente 1 | No lo puede ver: cada cliente solo ve sus pedidos |
| 6 | El admin sube el stock desde **Stock** | `inventario` cambia, `movimientos_inventario` registra el ajuste, T2 muestra `inventory:update` y A y B se actualizan solas |

**Última unidad.** Busca una variante con 1 unidad:

```sql
SELECT variante_id, producto_id, stock FROM inventario WHERE stock = 1;
```

Su nombre, talla y color están en catalog-db (`SELECT v.id, p.nombre, v.talla, v.color FROM variantes_producto v JOIN productos p ON p.id = v.producto_id WHERE v.id = <variante_id>;`). Pon esa prenda en la bolsa de los dos clientes, llena los dos checkouts con `4242 4242 4242 4242` y pulsa **Pagar** en las dos ventanas a la vez. Uno compra; el otro recibe el aviso de que no hay stock y **no se le cobra nada**. Funciona porque la compra es una transacción que bloquea la fila del stock: el segundo espera, ve que no quedan unidades y se cancela entero.

## 4.2 Prueba del login: PostgreSQL + Redis + Mongo

Qué hace cada base cuando alguien inicia sesión:

| Base                     | Qué guarda                                              | Qué se ve en la prueba                              |
| ------------------------ | ------------------------------------------------------- | --------------------------------------------------- |
| PostgreSQL (`auth_db`)   | Los usuarios y su contraseña cifrada                    | Contra esto compara Auth la contraseña que escribes |
| Redis (`auth-redis`)     | Un contador de intentos que se borra solo a los 60 s    | Cómo sube con cada error y cuándo bloquea           |
| Mongo (`logs`)           | La bitácora de todo lo que pasó                         | Cada intento: fallido, exitoso o bloqueado          |

**Ventanas abiertas:**

1. Terminal con auth_db: `docker compose exec auth-db psql -U auth_user -d auth_db`
2. Terminal con auth-redis: `docker compose exec auth-redis sh -c 'redis-cli -a $REDIS_PASSWORD --no-auth-warning'` (escribe `PING` → `PONG`)
3. Compass en **Lunaria logs → observability → logs**
4. La tienda en **Iniciar sesión**. En el ejemplo se usa `cliente2@correo.com`.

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

**Paso 3. Equivocarse 3 veces.** En la tienda entra con `cliente2@correo.com` y una contraseña mal escrita, 3 veces. Sale «Correo o contraseña incorrectos». Enseguida, en auth-redis:

```
KEYS *
GET auth:login:cuenta:cliente2@correo.com
TTL auth:login:cuenta:cliente2@correo.com
```

- `KEYS *`: dos contadores, uno por **cuenta** (`auth:login:cuenta:cliente2@correo.com`) y otro por **IP** (`auth:login:ip:...`).
- `GET`: `"3"`, los intentos.
- `TTL`: segundos que faltan para que se borre (menos de 60, bajando).

En Compass, filtro `{ "event": "login_failed" }` ordenado por `{ "timestamp": -1 }`: tus 3 intentos con la hora.

**Paso 4. Se borra solo.** Espera un minuto y repite `KEYS *`: vuelve a salir vacío. Equivocarse pocas veces no tiene consecuencias.

**Paso 5. El bloqueo (hay que ir rápido).** El límite es **8 intentos por cuenta en 60 segundos**; el reloj empieza en el primer intento y no se alarga.

1. Haz **9 intentos fallidos seguidos** en menos de un minuto.
2. Del 1 al 8: «Correo o contraseña incorrectos». **El 9.º**: «Demasiados intentos de inicio de sesión».
3. En auth-redis: `GET auth:login:cuenta:cliente2@correo.com` muestra `"9"` o más; `TTL` dice cuánto falta para el desbloqueo.
4. Escribe la contraseña **correcta**: **tampoco entra**. Mientras dura el bloqueo nadie entra a esa cuenta, ni el dueño: así se frena a quien intenta adivinar contraseñas.
5. En Compass, filtro `{ "status": 429 }`: los intentos bloqueados (429 = demasiados intentos).

**Paso 6. Desbloqueo.** Cuando `TTL` llega a 0, `KEYS *` sale vacío. Entra con la contraseña correcta: ahora sí. En Compass, `{ "event": "login_succeeded" }` muestra la entrada.

> Si después de equivocarte `KEYS *` sale vacío, pasó más de un minuto: repite los errores y consulta enseguida.

**Para explicarlo:** PostgreSQL es el dueño de los usuarios (valida la contraseña cifrada). Redis es la memoria rápida y temporal (cuenta los errores un minuto y bloquea). Mongo es la bitácora (deja constancia de cada intento).

## 4.3 Prueba de una compra: antes y después en cada base

La idea: mirar las 3 bases **antes** de comprar, comprar, y mirar **después** para ver qué cambió en cada una. Usa las 3 terminales de la sección 0.1.

### Antes de comprar

**auth_db**, anota el `id` de tu cliente (por ejemplo, xavier = 4):

```sql
SELECT id, nombre, correo FROM usuarios;
```

**catalog_db**, busca la prenda y anota el `variante_id` de la talla y el color que vas a comprar (cambia `camiseta` por lo que quieras):

```sql
SELECT p.id, p.nombre, p.precio, v.id AS variante_id, v.talla, v.color
FROM productos p JOIN variantes_producto v ON v.producto_id = p.id
WHERE p.nombre ILIKE '%camiseta%';
```

**sales_db**, el stock de esa variante (cambia `1003` por tu `variante_id`) y cuántos pedidos hay:

```sql
SELECT variante_id, stock FROM inventario WHERE variante_id = 1003;
SELECT count(*) FROM pedidos;
```

### La compra

Con tu cliente en la tienda:

1. Agrega la prenda a la bolsa (misma talla y color).
2. En el pago, marca la casa en el mapa (ver sección 4.4), escribe dirección y teléfono.
3. Elige **Envío normal** o activa **Servicio exprés**.
4. Tarjeta `4242 4242 4242 4242`, cualquier nombre, vencimiento `12/30`, CVV `123`.
5. **Pagar**: sale «Pago aprobado».

### Después de comprar

**catalog_db**: repite la consulta. **No cambió nada.** Catalog solo guarda las prendas, su precio y fotos; no vende.

**auth_db**: tampoco cambia. Auth solo comprobó quién eras al iniciar sesión.

**sales_db**: aquí pasa todo. Ejecuta una por una:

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

### Avanzar el pedido y ver el historial

1. Como admin: **Por preparar** → marcarlo preparado; luego **Repartos** → enviarlo con un repartidor (solo de lunes a sábado, 08:00 a 16:00).
2. En sales_db:

```sql
SELECT pedido_id, estado_anterior, estado_nuevo, fecha_cambio FROM historial_estado_pedido ORDER BY id DESC LIMIT 5;
```

Se ve cada paso: `pendiente → preparando → enviado`, y al confirmar, `entregado`.

### Qué explicar

- **Auth** sabe quién eres. **Catalog** sabe qué se vende y a qué precio. **Sales** registra la venta: pedido, pago, stock, entrega e historial.
- Todo lo de Sales ocurre en **una sola transacción**: si el pago falla, el stock no baja y no queda pedido a medias.
- Cada servicio toca solo su base. Se relacionan por números (`usuario_id`, `variante_id`), sin JOIN entre bases.

## 4.4 Envío normal, exprés y dirección exacta

**Formas de envío** (las dos gratis):

| Forma                                  | Cuándo se puede elegir                         | Cuándo llega                                                   |
| -------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------- |
| **Envío normal** (viene marcado)       | Siempre, las 24 horas                          | La siguiente jornada desde las 08:00 (sábado o domingo → lunes) |
| **Servicio exprés** (se activa con un clic) | Lunes a sábado, de 09:00 a 15:00          | Hoy, en menos de 1 hora: 10 min de preparación + el camino más corto por calles (Dijkstra) |

- Fuera de horario el botón exprés sale apagado con «Fuera de horario». Si la casa queda a más de 1 hora (por ejemplo Chillogallo, ~68 min), sale «Muy lejos».
- Solo se entrega dentro de la ciudad: hasta 15 km en línea recta desde la tienda (Parque La Carolina).
- Si alguien activa exprés a las 14:59 y paga a las 15:01, el servidor rechaza la compra **antes de cobrar** y pide elegir normal.
- Los repartidores salen de lunes a sábado, de 08:00 a 16:00. Fuera de esa hora el botón **Enviar** del admin está desactivado y el servidor también lo niega. Para probar fuera de horario: `ENTREGAS_SIN_HORARIO=true` en el `.env` y `docker compose up -d sales` (quítalo al terminar).
- Para las pruebas hay 2 repartidores activos: Carlos Vega y Daniela Ríos.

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

1. Escribe la dirección (calle y barrio) y pulsa **Buscar esta dirección en el mapa** (o Enter).
2. Elige tu lugar en la lista. Es una lista a propósito: «Chillogallo» también existe como calle en Calderón.
3. El mapa se acerca: toca la puerta exacta para ajustar el pin.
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

## 4.5 Mensajes con la tienda (las 24 horas)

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

## 5. Apagar las bases PostgreSQL

Se apaga **una a la vez**. En cada caso: comprobar → apagar → mirar → encender → comprobar que volvió.

### 5.1 Se cae sales-db (ventas)

```powershell
curl.exe -s http://localhost:3000/health/ready      # antes: "status":"ready"
docker compose stop sales-db
curl.exe -s http://localhost:3000/health/ready      # ahora: sales no está listo
```

| Prueba en la tienda              | Resultado esperado                                              |
| -------------------------------- | --------------------------------------------------------------- |
| Recargar la colección            | **Los productos se siguen viendo** (están en catalog-db), pero sin stock |
| Pagar algo                       | Error claro y **no cobra** nada                                 |
| Abrir Mis pedidos                | Error controlado                                                |
| Navegar, iniciar sesión          | Funciona                                                        |

```powershell
docker compose start sales-db
docker compose ps        # espera a que sales-db y sales digan (healthy)
curl.exe -s http://localhost:3000/health/ready      # vuelve "status":"ready"
```

El stock vuelve a mostrarse solo. No hace falta reiniciar Sales: se reconecta a su base.

### 5.2 Se cae catalog-db (catálogo)

Recarga la tienda justo antes, para que la lista esté en caché.

```powershell
docker compose stop catalog-db
```

| Prueba en la tienda                         | Resultado esperado                                           |
| ------------------------------------------- | ------------------------------------------------------------ |
| Recargar la colección enseguida             | **Se sigue viendo**: sale de la caché de catalog-redis       |
| Abrir un producto que no habías abierto     | Error controlado (no estaba en caché)                        |
| Esperar 1 minuto y recargar                 | La colección ya no carga: la caché expiró                    |
| Abrir Mis pedidos                           | **Funciona siempre**: los pedidos están en sales-db          |

En catalog-redis puedes mostrar con `TTL catalog:productos:publicos` cuánto le queda a la caché.

```powershell
docker compose start catalog-db
```

### 5.3 Se cae auth-db (usuarios)

```powershell
docker compose stop auth-db
```

| Prueba en la tienda              | Resultado esperado                                              |
| -------------------------------- | --------------------------------------------------------------- |
| Navegar el catálogo              | Funciona (es público)                                           |
| Iniciar sesión                   | Error controlado                                                |
| Mis pedidos (con sesión abierta) | Se niega: no se puede confirmar que la sesión siga vigente      |

```powershell
docker compose start auth-db
```

### 5.4 Se cae logs-db (MongoDB)

```powershell
docker compose stop logs-db
```

La tienda funciona igual. La consola de logs (:5175) dice que no hay logs disponibles. Haz algo en la tienda (por ejemplo, abre un producto) y anota la hora.

```powershell
docker compose start logs-db
```

En unos segundos, la consola muestra también lo que hiciste **mientras estaba apagada**: los servicios siguen escribiendo sus logs en archivos y Observability los carga al volver. No se pierde nada.

## 6. Apagar los Redis

### 6.1 Se cae catalog-redis (caché)

Ten abierta una terminal con `docker compose logs -f catalog`.

```powershell
docker compose stop catalog-redis
curl.exe -s http://localhost:3000/health/ready
```

| Qué mirar                        | Resultado esperado                                              |
| -------------------------------- | --------------------------------------------------------------- |
| `health/ready`                   | Informa que a Catalog le falta su Redis (`503`)                 |
| Recargar la tienda               | **Todo se ve igual**: Catalog lee directo de catalog-db         |
| Logs de catalog                  | Un aviso `dependency_unavailable` (lo registra una sola vez)    |

```powershell
docker compose start catalog-redis
```

Recarga la tienda y, en catalog-redis, `KEYS *`: la caché se vuelve a llenar sola. En los logs aparece `dependency_ready`.

### 6.2 Se cae auth-redis (intentos de login)

```powershell
docker compose stop auth-redis
```

| Qué mirar                        | Resultado esperado                                              |
| -------------------------------- | --------------------------------------------------------------- |
| `health/ready`                   | Informa que a Auth le falta su Redis (`503`)                    |
| Cerrar sesión y volver a entrar  | **Funciona**: Auth cuenta los intentos en memoria mientras tanto |
| Fallar la contraseña 9 veces     | Igual se bloquea (el límite sigue activo, en memoria)          |

```powershell
docker compose start auth-redis
```

### 6.3 Se cae event-bus (tiempo real)

Ten la ventana A en el seguimiento de un pedido y la ventana B en el panel del admin.

```powershell
docker compose stop event-bus
```

| Prueba                                              | Resultado esperado                                             |
| --------------------------------------------------- | -------------------------------------------------------------- |
| `health/ready`                                      | `ready`: la tienda sigue completa                              |
| Comprar, ver pedidos                                | Funciona                                                       |
| El admin cambia el estado de un pedido              | Se guarda, pero la ventana A **no cambia sola**                |
| Recargar la ventana A                               | Ahora sí aparece el cambio (estaba guardado en sales-db)       |

```powershell
docker compose start event-bus
```

En event-bus, `PUBSUB CHANNELS` vuelve a mostrar `tienda:tiempo-real`: Realtime se suscribió solo. Los cambios vuelven a llegar en vivo.

## 7. Resumen

| Se cae          | Sigue funcionando                              | Deja de funcionar                         | Al encenderlo                       |
| --------------- | ---------------------------------------------- | ----------------------------------------- | ----------------------------------- |
| `sales-db`      | Catálogo (sin stock), login                    | Comprar, ver pedidos                      | Vuelve solo                         |
| `catalog-db`    | Lista en caché (1 min), pedidos, login         | Productos fuera de caché                  | Vuelve solo                         |
| `auth-db`       | Catálogo                                       | Iniciar sesión, rutas privadas            | Vuelve solo                         |
| `logs-db`       | Toda la tienda                                 | Consultar logs                            | Recupera también los logs de la caída |
| `catalog-redis` | Toda la tienda (lee de PostgreSQL)             | Nada; solo va un poco más lento           | La caché se vuelve a llenar         |
| `auth-redis`    | Toda la tienda (intentos en memoria)           | Nada                                      | Vuelve a contar en Redis            |
| `event-bus`     | Toda la tienda                                 | Los avisos en vivo (aparecen al recargar) | Realtime se vuelve a suscribir      |

Cada base es de un solo servicio: si una cae, solo se afecta lo que depende de ella y el resto sigue atendiendo. Ningún error cobra de más ni descuenta stock a medias, porque cada compra es una transacción: se guarda completa o no se guarda.

El script `scripts/prueba-funcional.ps1 -Desde 9 -Hasta 9` hace todas estas caídas de forma automática y comprueba cada resultado.
