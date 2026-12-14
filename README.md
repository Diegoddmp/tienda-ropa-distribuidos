# Tienda Virtual de Ropa · Sistemas Distribuidos

React y Vite sirven la tienda. El API Gateway recibe HTTP y Socket.IO en el puerto `3000` y los reenvía al backend Express del primer parcial en el puerto `3003`. El backend conserva sus rutas y su conexión a PostgreSQL.

## Preparación

Usa Node.js 24, la versión utilizada en la verificación. Ejecuta los comandos desde la raíz del repositorio. Si faltan dependencias locales, instálalas con los archivos de bloqueo.

```powershell
npm.cmd ci --prefix backend
npm.cmd ci --prefix client
npm.cmd ci --prefix services/api-gateway
```

El backend requiere PostgreSQL disponible y su configuración local en `backend/.env`. Para preparar una instalación nueva puedes copiar `backend/.env.example` a `backend/.env` y completar los valores localmente.

## Arranque local

**Terminal 1 · Backend y PostgreSQL**

```powershell
$env:PORT = '3003'
npm.cmd run dev --prefix backend
```

La variable de PowerShell tiene prioridad sobre el valor de `PORT` de un `.env` ya existente.

**Terminal 2 · API Gateway**

```powershell
$env:GATEWAY_PORT = '3000'
$env:BACKEND_URL = 'http://127.0.0.1:3003'
npm.cmd start --prefix services/api-gateway
```

El Gateway escucha en `127.0.0.1`. Ambos valores del ejemplo son sus valores predeterminados.

**Terminal 3 · Frontend**

```powershell
npm.cmd run dev --prefix client -- --host localhost --port 5173 --strictPort
```

Abre `http://localhost:5173` en el navegador. El frontend sigue usando `http://localhost:3000` para la API y los eventos.

## Comprobaciones

Las pruebas de abajo cubren los contratos REST, el manejo de fallos del proxy y Socket.IO. Las compras y ajustes se ejecutan con un pool simulado en memoria.

```powershell
node --test backend/test/realtime.test.cjs client/test/orderTracking.test.js scripts/test-api-gateway.cjs
```

Con los procesos arrancados, comprueba el Gateway y las rutas de lectura.

```powershell
Invoke-RestMethod 'http://localhost:3000/health'
Invoke-RestMethod 'http://localhost:3000/health/ready'

$rutas = '/api/productos', '/api/categorias', '/api/inventario', '/api/pedidos'
foreach ($ruta in $rutas) {
    $respuesta = Invoke-WebRequest -UseBasicParsing "http://localhost:3000$ruta"
    [pscustomobject]@{ Ruta = $ruta; Estado = [int]$respuesta.StatusCode }
}
```

`/health` confirma que el Gateway está escuchando. `/health/ready` confirma que el backend responde a `GET /` y devuelve `503` si el backend no está disponible. Ante un fallo de conexión al reenviar una petición, el Gateway devuelve `502` y deja el reintento a quien hizo la petición.
