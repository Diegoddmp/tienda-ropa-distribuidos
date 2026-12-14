# Tienda Virtual de Ropa · Sistemas Distribuidos

React y Vite sirven la tienda en `5173`. El Gateway responde a `GET /` y recibe las rutas y eventos en `3000`. Envía `/api/productos` y `/api/categorias` a Catalog en `3002`, y `/api/pedidos`, `/api/inventario` y `/socket.io/` a Sales en `3003`. Los dos servicios de datos usan la misma base PostgreSQL en `5432`. El código de `backend/` se conserva como respaldo.

## Preparación

Usa Node.js 24, la versión utilizada en la verificación. Ejecuta los comandos desde la raíz del repositorio. Si faltan dependencias locales, instálalas con los archivos de bloqueo.

```powershell
npm.cmd ci --prefix client
npm.cmd ci --prefix services/api-gateway
npm.cmd ci --prefix services/catalog
npm.cmd ci --prefix services/sales
```

Catalog y Sales requieren PostgreSQL. Si ya tienes `backend/.env`, puedes reutilizar ese archivo para ambos procesos con `CATALOG_ENV_FILE` y `SALES_ENV_FILE`. También puedes copiar los respectivos `.env.example` a `.env` dentro de cada servicio, completar las variables localmente y omitir las variables que apuntan al archivo compartido.

## Arranque local

**Terminal 1 · Catalog Service**

```powershell
$env:CATALOG_PORT = '3002'
$env:CATALOG_ENV_FILE = (Resolve-Path 'backend/.env').Path
npm.cmd start --prefix services/catalog
```

**Terminal 2 · Sales Service**

```powershell
$env:SALES_PORT = '3003'
$env:SALES_ENV_FILE = (Resolve-Path 'backend/.env').Path
npm.cmd start --prefix services/sales
```

**Terminal 3 · API Gateway**

```powershell
$env:GATEWAY_PORT = '3000'
$env:CATALOG_URL = 'http://127.0.0.1:3002'
$env:SALES_URL = 'http://127.0.0.1:3003'
npm.cmd start --prefix services/api-gateway
```

Catalog, Sales y el Gateway escuchan en `127.0.0.1`. Los puertos y destinos del ejemplo son los valores predeterminados.

**Terminal 4 · Frontend**

```powershell
npm.cmd run dev --prefix client -- --host localhost --port 5173 --strictPort
```

Abre `http://localhost:5173` en el navegador. El frontend sigue usando `http://localhost:3000` para la API y los eventos.

## Comprobaciones

Las pruebas de abajo cubren los contratos REST, el manejo de fallos del proxy, las transacciones de Sales y Socket.IO. Las compras y ajustes de esta suite se ejecutan con un pool simulado en memoria.

```powershell
node --test backend/test/realtime.test.cjs client/test/orderTracking.test.js scripts/test-api-gateway.cjs
```

Con los procesos arrancados, comprueba el Gateway y las rutas de lectura.

```powershell
Invoke-RestMethod 'http://localhost:3000/health'
Invoke-RestMethod 'http://localhost:3000/health/ready'
Invoke-RestMethod 'http://localhost:3002/health/ready'
Invoke-RestMethod 'http://localhost:3003/health'
Invoke-RestMethod 'http://localhost:3003/health/ready'

$rutas = '/api/productos', '/api/categorias', '/api/inventario', '/api/pedidos'
foreach ($ruta in $rutas) {
    $respuesta = Invoke-WebRequest -UseBasicParsing "http://localhost:3000$ruta"
    [pscustomobject]@{ Ruta = $ruta; Estado = [int]$respuesta.StatusCode }
}
```

`/health` comprueba cada proceso. La disponibilidad de Catalog y Sales consulta PostgreSQL. El Gateway consulta `/health/ready` en ambos servicios, informa el estado de cada destino y devuelve `503` si alguno falla. Las rutas del otro servicio siguen disponibles. Ante un fallo de conexión al reenviar una petición, el Gateway devuelve `502` sin reintentar la solicitud.
