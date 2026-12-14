# Tienda Virtual de Ropa · Sistemas Distribuidos

React y Vite sirven la tienda en `5173`. El Gateway responde a `GET /` y recibe las rutas y eventos en `3000`. Envía `/api/auth` a Auth en `3001`, `/api/productos` y `/api/categorias` a Catalog en `3002`, y `/api/pedidos`, `/api/inventario` y `/socket.io/` a Sales en `3003`. Los tres servicios usan la misma base PostgreSQL en `5432`. Auth expone el estado del proceso en `/api/auth/health`. El código de `backend/` se conserva como respaldo.

> **Seguridad:** el `.env` de la raíz necesita `JWT_SECRET` (mínimo 32 caracteres) y `GOOGLE_CLIENT_ID`. Crear un administrador, la matriz de permisos y las transacciones de pedidos están en [Seguridad y transacciones](docs/SEGURIDAD.md).

## Desarrollo con Docker Compose

En cada equipo, clona el repositorio y trabaja con la rama de arquitectura una vez que incluya los cambios publicados por el equipo.

```powershell
git clone --branch feature/arquitectura https://github.com/Diegoddmp/tienda-ropa-distribuidos.git
Set-Location tienda-ropa-distribuidos
```

Abre Docker Desktop con el motor de contenedores Linux y ejecuta los comandos desde la raíz del repositorio. Para inicializar una base nueva de Compose, crea el `.env` raíz si aún no existe y completa `POSTGRES_PASSWORD` con una contraseña exclusiva de tu entorno. En cada equipo, el proyecto predeterminado crea su propio volumen con el esquema y las categorías iniciales del repositorio. Los productos, variantes, inventario y pedidos de desarrollo deben ser ficticios. Si ya existe un volumen local de esa copia, Compose lo conserva y vuelve a usar.

```powershell
if (-not (Test-Path -LiteralPath '.env')) {
    Copy-Item -LiteralPath '.env.example' -Destination '.env'
}
notepad.exe .env
docker compose config --quiet
docker compose build
docker compose up -d --wait
docker compose ps
```

Abre `http://localhost:5173`. El navegador usa `http://localhost:3000` para la API y Socket.IO. Solo estos dos puertos se publican, en `127.0.0.1`. Los destinos del Gateway usan `auth`, `catalog` y `sales` en la red privada `internal`. PostgreSQL escucha en `postgres:5432` dentro de esa misma red. La red `edge` conecta frontend y Gateway con sus puertos publicados.

Los cinco Dockerfiles instalan dependencias con `npm ci`. Los servicios ejecutan Node.js 24. El frontend se compila con Node.js 24 y Nginx sirve los archivos estáticos y las rutas de React. PostgreSQL 17 usa el volumen `postgres_data` del proyecto. En un volumen nuevo, el contenedor aplica `database/schema_final.sql` y luego `database/seed.sql`. El seed crea categorías. La base de la tienda que ya existe en Windows conserva su propio puerto y sus datos.

```powershell
Invoke-RestMethod 'http://localhost:3000/health/ready'
Invoke-RestMethod 'http://localhost:3000/api/auth/health'
docker compose logs --tail 100 frontend api-gateway auth catalog sales postgres
docker compose stop
```

`docker compose stop` conserva los contenedores y el volumen. Para volver a levantar el proyecto usa `docker compose up -d --wait`. Para respaldar o restaurar una base en un proyecto separado, consulta el [procedimiento de PostgreSQL](docs/POSTGRES_DOCKER.md).

La [guía de logs](docs/LOGS.md) explica cómo ver los registros en Docker Desktop y PowerShell, configurar niveles y contar registros por nivel.

La tienda migrada de la máquina original se inicia con el proyecto separado `tienda-ropa-migrada`. Sus [comandos de arranque y reversión](docs/OPERACION_MIGRADA.md) se aplican en la máquina que contiene el volumen restaurado. Para desarrollo en otras máquinas, usa el arranque anterior con un volumen propio.

El [mapa de trabajo colaborativo](docs/TRABAJO_COLABORATIVO.md) identifica dónde continuar seguridad, transacciones, manejo de errores y observabilidad, y documenta el resultado de `npm audit`.

## Ejecución local sin Docker

Usa Node.js 24, la versión utilizada en la verificación. Ejecuta los comandos desde la raíz del repositorio. Si faltan dependencias locales, instálalas con los archivos de bloqueo.

```powershell
npm.cmd ci --prefix client
npm.cmd ci --prefix services/api-gateway
npm.cmd ci --prefix services/auth
npm.cmd ci --prefix services/catalog
npm.cmd ci --prefix services/sales
```

Auth, Catalog y Sales requieren PostgreSQL para quedar listos. Si ya tienes `backend/.env`, puedes reutilizar ese archivo con `AUTH_ENV_FILE`, `CATALOG_ENV_FILE` y `SALES_ENV_FILE`. También puedes copiar los respectivos `.env.example` a `.env` dentro de cada servicio, completar las variables localmente y omitir las variables que apuntan al archivo compartido. La estructura de las tablas existentes está en [Auth Service](docs/AUTH_SERVICE.md).

### Arranque local

**Terminal 1 · Auth Service**

```powershell
$env:AUTH_PORT = '3001'
$env:AUTH_HOST = '127.0.0.1'
$env:AUTH_ENV_FILE = (Resolve-Path 'backend/.env').Path
npm.cmd start --prefix services/auth
```

**Terminal 2 · Catalog Service**

```powershell
$env:CATALOG_PORT = '3002'
$env:CATALOG_ENV_FILE = (Resolve-Path 'backend/.env').Path
npm.cmd start --prefix services/catalog
```

**Terminal 3 · Sales Service**

```powershell
$env:SALES_PORT = '3003'
$env:SALES_ENV_FILE = (Resolve-Path 'backend/.env').Path
npm.cmd start --prefix services/sales
```

**Terminal 4 · API Gateway**

```powershell
$env:GATEWAY_PORT = '3000'
$env:AUTH_URL = 'http://127.0.0.1:3001'
$env:CATALOG_URL = 'http://127.0.0.1:3002'
$env:SALES_URL = 'http://127.0.0.1:3003'
npm.cmd start --prefix services/api-gateway
```

Auth, Catalog, Sales y el Gateway escuchan en `127.0.0.1` de forma predeterminada. `AUTH_HOST` permite cambiar la interfaz de escucha de Auth. Los puertos y destinos del ejemplo son los valores predeterminados.

**Terminal 5 · Frontend**

```powershell
npm.cmd run dev --prefix client -- --host localhost --port 5173 --strictPort
```

Abre `http://localhost:5173` en el navegador. El frontend sigue usando `http://localhost:3000` para la API y los eventos.

## Comprobaciones

Las pruebas de abajo cubren los contratos REST, el formato de errores, la disponibilidad, las transacciones de Sales y Socket.IO. Las compras y ajustes de esta suite se ejecutan con un pool simulado en memoria. El [contrato de errores](docs/ERRORES_HTTP.md) incluye instrucciones para PowerShell y Postman.

```powershell
node --test backend/test/realtime.test.cjs client/test/orderTracking.test.js client/test/apiError.test.js scripts/test-api-gateway.cjs scripts/test-catalog-errors.cjs scripts/test-logging.cjs scripts/test-auth.cjs
```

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

`/health` comprueba cada proceso. La disponibilidad de Auth, Catalog y Sales consulta PostgreSQL. El Gateway consulta `/health/ready` en los tres servicios, informa el estado de cada destino y devuelve `503` si alguno falla. Ante un fallo de conexión al reenviar una petición, devuelve `502`, o `504` si agota la espera. Catalog, Sales y Socket.IO mantienen sus destinos propios, y el Gateway reenvía cada solicitud una sola vez.
