# Tienda Virtual de Ropa · Sistemas Distribuidos

React y Vite sirven la tienda en `5173`. El Gateway responde a `GET /` y recibe las rutas y eventos en `3000`. Envía `/api/auth` a Auth en `3001`, `/api/productos` y `/api/categorias` a Catalog en `3002`, `/api/pedidos`, `/api/inventario` y `/api/pagos` a Sales en `3003`, y `/socket.io/` a Realtime en `3005`. Los WebSockets también están distribuidos: Sales publica los eventos en un bus Redis (`event-bus`) y Realtime, que puede tener varias réplicas, los entrega a los navegadores. Auth expone el estado del proceso en `/api/auth/health`.

**Los logs no forman parte de la tienda.** Se consultan en la **consola de administración**, una aplicación aparte en `http://localhost:5175` (otra ventana, solo para administradores). Su propio nginx llega a Auth (login) y a Observability (`/api/logs`, puerto `3004`) por la red privada `admin`. El Gateway de la tienda no publica `/api/logs`. Detalles: [Observabilidad](docs/OBSERVABILIDAD.md).

**Bases propias por servicio (relacionales y NoSQL):** Auth usa `auth-db` (PostgreSQL) y `auth-redis` (Redis, intentos de login); Catalog usa `catalog-db` (PostgreSQL) y `catalog-redis` (Redis, caché); Sales usa `sales-db` (PostgreSQL); Sales y Realtime comparten solo el bus de eventos `event-bus` (Redis pub/sub, no guarda datos); Observability usa `logs-db` (MongoDB, logs). Cada base es un contenedor propio con credenciales y red privada propias. El stock vive en Sales. Los servicios se comunican por HTTP interno. Detalles: [Arquitectura](docs/ARQUITECTURA.md).

**Catálogo por público:** cada producto es de `hombre`, `mujer`, `ninos` o `unisex`. La tienda tiene el menú Mujer · Hombre · Niños, y las fotos están en `imagenes/productos/<publico>/` con sus licencias en `imagenes/productos/CREDITOS.md`.

> **¿Dónde está cada cosa?** La estructura en capas, los principios SOLID, los patrones de diseño y una tabla para encontrar cualquier parte del código están en [Arquitectura](docs/ARQUITECTURA.md).

| Funcionalidad | Documento |
|---|---|
| Levantar, cargar datos de prueba, conectar DBeaver y probar todo | [Conexiones y pruebas](docs/CONEXIONES_Y_PRUEBAS.md) |
| Consola de administración de logs (separada de la tienda) | [Observabilidad](docs/OBSERVABILIDAD.md) |
| Checkout con tarjeta simulada, idempotencia y reembolsos | [Pagos simulados](docs/PAGOS_SIMULADOS.md) |
| Panel de observabilidad para administradores | [Observabilidad](docs/OBSERVABILIDAD.md) |

> **Seguridad:** el `.env` de la raíz necesita `JWT_SECRET` (mínimo 32 caracteres) y `GOOGLE_CLIENT_ID`. Crear un administrador, la matriz de permisos y las transacciones de pedidos están en [Seguridad y transacciones](docs/SEGURIDAD.md).

## Desarrollo con Docker Compose

En cada equipo, clona el repositorio y trabaja con la rama de arquitectura una vez que incluya los cambios publicados por el equipo.

```powershell
git clone --branch feature/arquitectura https://github.com/Diegoddmp/tienda-ropa-distribuidos.git
Set-Location tienda-ropa-distribuidos
```

Abre Docker Desktop con el motor de contenedores Linux y ejecuta los comandos desde la raíz del repositorio. Crea el `.env` raíz si aún no existe y completa `AUTH_DB_PASSWORD`, `CATALOG_DB_PASSWORD`, `SALES_DB_PASSWORD`, `INTERNAL_TOKEN` y `JWT_SECRET` con valores exclusivos de tu entorno (el comando para generarlos está en `.env.example`). En cada equipo, el proyecto predeterminado crea tres volúmenes de base; cada servicio aplica sus migraciones al arrancar y siembra los roles y las categorías iniciales. Los productos, variantes, inventario y pedidos de desarrollo deben ser ficticios. Si ya existe un volumen local de esa copia, Compose lo conserva y vuelve a usar.

```powershell
if (-not (Test-Path -LiteralPath '.env')) {
    Copy-Item -LiteralPath '.env.example' -Destination '.env'
}
notepad.exe .env
docker compose config --quiet
docker compose up -d --build --wait
docker compose ps
```

Abre `http://localhost:5173` para la tienda. El navegador usa `http://localhost:3000` para la API y Socket.IO. Los logs se ven en otra ventana, en la consola de administración: `http://localhost:5175`. Solo esos tres puertos se publican, y únicamente en `127.0.0.1`. Los destinos del Gateway usan `auth`, `catalog`, `sales` y `realtime` en la red privada `internal`. Cada base PostgreSQL escucha en `5432` solo dentro de su red (`auth_data`, `catalog_data`, `sales_data`), compartida únicamente con su servicio. Lo mismo ocurre con Redis (`auth_cache`, `catalog_cache`, y `events` para el bus de eventos) y MongoDB (`logs_data`). Cómo conectarse a cada base para probar: [Conexiones y pruebas](docs/CONEXIONES_Y_PRUEBAS.md#3-conectarse-a-las-bases). La red `edge` conecta frontend y Gateway con sus puertos publicados. La red `admin_edge` publica la consola y la red privada `admin` la une solo con Auth y Observability.

Los ocho Dockerfiles instalan dependencias con `npm ci`. Las imágenes de los servicios se construyen desde la raíz del repositorio porque incluyen la librería común `packages/shared`. Los servicios ejecutan Node.js 24. El frontend y la consola de administración se compilan con Node.js 24 y Nginx sirve sus archivos estáticos. Las bases usan los volúmenes `auth_db_data`, `catalog_db_data`, `sales_db_data` y `logs_db_data` (Redis no persiste: es contador, caché y bus de eventos). Las migraciones están en `services/<servicio>/migrations/`.

```powershell
Invoke-RestMethod 'http://localhost:3000/health/ready'
Invoke-RestMethod 'http://localhost:3000/api/auth/health'
docker compose logs --tail 100 frontend admin-console api-gateway auth catalog sales observability auth-db catalog-db sales-db auth-redis catalog-redis logs-db
docker compose stop
```

### Conectar DBeaver u otro cliente

Las bases no publican puertos. Para revisarlas desde este equipo, levanta la tienda con `compose.dbeaver.yaml`, que las expone solo en `127.0.0.1`:

```powershell
docker compose -f compose.yaml -f compose.dbeaver.yaml up -d --wait
```

| Base | Host y puerto | Base de datos | Usuario | Contraseña (.env) |
|---|---|---|---|---|
| Auth | `localhost:5433` | `auth_db` | `auth_user` | `AUTH_DB_PASSWORD` |
| Catalog | `localhost:5434` | `catalog_db` | `catalog_user` | `CATALOG_DB_PASSWORD` |
| Sales | `localhost:5435` | `sales_db` | `sales_user` | `SALES_DB_PASSWORD` |

Un `docker compose up` sin ese archivo vuelve a cerrar los puertos. Para dejarlos siempre abiertos en tu equipo, agrega al `.env` la línea `COMPOSE_FILE=compose.yaml;compose.dbeaver.yaml`.

### Datos de prueba

Las bases nuevas solo traen roles y categorías. Para probar la tienda con datos **ficticios** (3 cuentas, 62 productos con stock, pedidos y pagos simulados), ejecuta con la tienda levantada:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/cargar-datos-prueba.ps1
```

Carga `database/datos-prueba/auth.sql` en `auth-db`, `catalog.sql` en `catalog-db` y `sales.sql` en `sales-db`. Se puede repetir sin duplicar datos. Cuentas: `admin@tienda.test` (administrador), `ana@tienda.test` y `luis@tienda.test` (clientes), todas con la clave `Prueba123!`. La camiseta talla L tiene 1 unidad y el jean talla L está agotado, para probar esos casos.

`docker compose stop` conserva los contenedores y el volumen. Para volver a levantar el proyecto usa `docker compose up -d --wait`.

La [guía de logs](docs/LOGS.md) explica cómo ver los registros en Docker Desktop y PowerShell, configurar niveles y contar registros por nivel.

El [mapa de trabajo colaborativo](docs/TRABAJO_COLABORATIVO.md) identifica dónde continuar seguridad, transacciones, manejo de errores y observabilidad, y documenta el resultado de `npm audit`.

## Ejecución local sin Docker

Usa Node.js 24, la versión utilizada en la verificación. Ejecuta los comandos desde la raíz del repositorio. Si faltan dependencias locales, instálalas con los archivos de bloqueo.

```powershell
npm.cmd ci --prefix packages/shared
npm.cmd ci --prefix services/observability
npm.cmd ci --prefix client
npm.cmd ci --prefix services/api-gateway
npm.cmd ci --prefix services/auth
npm.cmd ci --prefix services/catalog
npm.cmd ci --prefix services/sales
npm.cmd ci --prefix services/realtime
```

Auth, Catalog y Sales requieren PostgreSQL para quedar listos. Cada uno usa su propia base (`DB_NAME`, `DB_USER`, `DB_PASSWORD`) y crea sus tablas al arrancar. Catalog y Sales necesitan además el mismo `INTERNAL_TOKEN` (mínimo 32 caracteres), y `SALES_URL=http://127.0.0.1:3003` y `CATALOG_URL=http://127.0.0.1:3002` respectivamente. Para observabilidad local, arranca `services/observability` con `LOG_SOURCES` apuntando a las carpetas `logs/` de cada servicio. Sin `REDIS_URL` Auth y Catalog usan memoria, y sin `MONGO_URL` Observability lee los archivos directamente, así que en local no hace falta levantar Redis ni MongoDB. Docker Compose ya configura todo esto. Copia los respectivos `.env.example` a `.env` dentro de cada servicio y completa los valores locales. Configura `SESSION_AUTH_URL=http://127.0.0.1:3001` en Catalog, Sales y Observability para aplicar revocación también fuera de Docker. La estructura de las tablas existentes está en [Auth Service](docs/AUTH_SERVICE.md).

### Arranque local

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

## Gestión del catálogo desde el panel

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

Eliminar un producto o una variante lo retira de la venta y conserva su historial. Si un alta queda pendiente de sincronización, la fila lo indica y se actualiza cuando Sales la confirma. Para ver la tienda, cierra sesión o entra con una cuenta de cliente. Qué puede hacer cada rol: [Seguridad](docs/SEGURIDAD.md#roles-y-permisos).

## API y consistencia

- La única creación de pedidos es `POST /api/pagos/checkout` con JWT e `Idempotency-Key`. La ruta heredada `POST /api/pedidos` devuelve `405` a usuarios autenticados.
- Categorías ofrece CRUD en `/api/categorias`. Las variantes usan `/api/productos/:productoId/variantes`. Las lecturas son públicas y las escrituras requieren un administrador. Se bloquea el borrado de categorías en uso; las variantes se desactivan para conservar el historial.
- Catalog guarda cada alta de stock en su base junto al producto o variante. Sales registra el stock con una operación idempotente. Si Sales no responde, Catalog devuelve `202` y el registro queda fuera de venta hasta sincronizarse. [Arquitectura](docs/ARQUITECTURA.md)
- Auth emite y revoca sesiones. Ante una caída de Auth, las consultas públicas siguen disponibles y las operaciones protegidas devuelven `503` si no se puede comprobar la sesión. [Seguridad](docs/SEGURIDAD.md)

## Comprobaciones

Las pruebas de abajo cubren los contratos REST, el formato de errores, la disponibilidad, las transacciones de Sales y Socket.IO. Las compras y ajustes de esta suite se ejecutan con un pool simulado en memoria. El [contrato de errores](docs/ERRORES_HTTP.md) incluye instrucciones para PowerShell y Postman.

```powershell
node --test tests/realtime.test.cjs client/test/orderTracking.test.js client/test/apiError.test.js client/test/tarjeta.test.js client/test/permisos.test.js client/test/recorrido.test.js client/test/envio.test.js scripts/test-permisos.cjs scripts/test-usuarios.cjs scripts/test-avisos.cjs scripts/test-entregas.cjs scripts/test-repartos.cjs scripts/test-api-gateway.cjs scripts/test-catalog-errors.cjs scripts/test-logging.cjs scripts/test-auth.cjs scripts/test-pagos.cjs scripts/test-observabilidad.cjs
npm.cmd test --prefix services/catalog
npm.cmd test --prefix services/observability
npm.cmd test --prefix services/realtime
npm.cmd run lint --prefix client
npm.cmd run build --prefix client
npm.cmd test --prefix admin-console
npm.cmd run lint --prefix admin-console
npm.cmd run build --prefix admin-console
```

Las líneas `npm.cmd test` de `services/` prueban la caché de Catalog con un Redis simulado, la ingesta de logs con un MongoDB simulado y la entrega de eventos de Realtime con un bus en memoria. Resultados esperados y cómo probar contra las bases reales: [Conexiones y pruebas](docs/CONEXIONES_Y_PRUEBAS.md#5-pruebas-automáticas).

La prueba de punta a punta usa un proyecto Docker de prueba ya levantado, con datos ficticios y un administrador creado para ella. Recorre login, producto, checkout aprobado, rechazado, repetido e idempotente, último stock, cancelación con reembolso, permisos y observabilidad.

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

Para probar caídas utiliza un proyecto aislado con prefijo `tienda-verificacion-` y un puerto alternativo para el Gateway. El script `scripts/e2e-fallos.mjs` valida el nombre del proyecto y el puerto publicado antes de detener un servicio. Consulta [pruebas de tolerancia a fallos](docs/CONEXIONES_Y_PRUEBAS.md#tolerancia-a-fallos).

Con los procesos arrancados, comprueba el Gateway y las rutas de lectura.

```powershell
Invoke-RestMethod 'http://localhost:3000/health'
Invoke-RestMethod 'http://localhost:3000/health/ready'
Invoke-RestMethod 'http://localhost:3000/api/auth/health'
Invoke-RestMethod 'http://localhost:3001/health/ready'
Invoke-RestMethod 'http://localhost:3002/health/ready'
Invoke-RestMethod 'http://localhost:3003/health'
Invoke-RestMethod 'http://localhost:3003/health/ready'

$rutas = '/api/productos', '/api/categorias', '/api/inventario', '/api/pedidos'
foreach ($ruta in $rutas) {
    $respuesta = Invoke-WebRequest -UseBasicParsing "http://localhost:3000$ruta"
    [pscustomobject]@{ Ruta = $ruta; Estado = [int]$respuesta.StatusCode }
}
```

`/health` comprueba cada proceso. La disponibilidad de Auth y Catalog consulta PostgreSQL y su Redis, la de Sales consulta PostgreSQL, la de Realtime el bus de eventos y la de Observability consulta MongoDB. El Gateway consulta `/health/ready` en Auth, Catalog y Sales, informa el estado de cada destino y devuelve `503` si alguno falla. Observability no pasa por el Gateway: si se detiene, la tienda sigue vendiendo y solo la consola de logs responde `502`. Ante un fallo de conexión al reenviar una petición, devuelve `502`, o `504` si agota la espera. Catalog, Sales y Realtime (Socket.IO) mantienen sus destinos propios, y el Gateway reenvía cada solicitud una sola vez.
