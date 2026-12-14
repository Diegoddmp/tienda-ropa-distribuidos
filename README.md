# Tienda Virtual de Ropa · Sistemas Distribuidos

React y Vite sirven la tienda en `5173`. El API Gateway recibe HTTP y Socket.IO en `3000`. Sales Service atiende `/api/pedidos`, `/api/inventario` y `/socket.io/` en `3003`. El monolito temporal atiende `GET /`, `/api/productos` y `/api/categorias` a través del Gateway desde `3004`. Los dos servicios de datos consultan la misma base PostgreSQL en `5432`.

## Preparación

Usa Node.js 24, la versión utilizada en la verificación. Ejecuta los comandos desde la raíz del repositorio. Si faltan dependencias locales, instálalas con los archivos de bloqueo.

```powershell
npm.cmd ci --prefix backend
npm.cmd ci --prefix client
npm.cmd ci --prefix services/api-gateway
npm.cmd ci --prefix services/sales
```

El monolito requiere PostgreSQL y su configuración local en `backend/.env`. Sales puede leer ese mismo archivo mediante `SALES_ENV_FILE`. Para configurar Sales por separado, copia `services/sales/.env.example` a `services/sales/.env`, completa sus variables de PostgreSQL y arranca el servicio sin definir `SALES_ENV_FILE`.

## Arranque local

**Terminal 1 · Monolito temporal**

```powershell
$env:PORT = '3004'
npm.cmd run dev --prefix backend
```

La variable de PowerShell tiene prioridad sobre el valor de `PORT` de un `.env` ya existente.

**Terminal 2 · Sales Service**

```powershell
$env:SALES_PORT = '3003'
$env:SALES_ENV_FILE = (Resolve-Path 'backend/.env').Path
npm.cmd start --prefix services/sales
```

**Terminal 3 · API Gateway**

```powershell
$env:GATEWAY_PORT = '3000'
$env:BACKEND_URL = 'http://127.0.0.1:3004'
$env:SALES_URL = 'http://127.0.0.1:3003'
npm.cmd start --prefix services/api-gateway
```

Sales y el Gateway escuchan en `127.0.0.1`. Los puertos y destinos del ejemplo son los valores predeterminados.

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
Invoke-RestMethod 'http://localhost:3003/health'
Invoke-RestMethod 'http://localhost:3003/health/ready'

$rutas = '/api/productos', '/api/categorias', '/api/inventario', '/api/pedidos'
foreach ($ruta in $rutas) {
    $respuesta = Invoke-WebRequest -UseBasicParsing "http://localhost:3000$ruta"
    [pscustomobject]@{ Ruta = $ruta; Estado = [int]$respuesta.StatusCode }
}
```

`/health` comprueba cada proceso. La disponibilidad de Sales consulta PostgreSQL. La del Gateway comprueba `GET /` en el monolito y `/health/ready` en Sales, informa el estado de cada destino y devuelve `503` si alguno falla. Las rutas del otro destino siguen disponibles. Ante un fallo de conexión al reenviar una petición, el Gateway devuelve `502` sin reintentar la solicitud.
