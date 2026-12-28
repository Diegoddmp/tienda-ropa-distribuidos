# Lunaria · Tienda virtual de ropa con sistemas distribuidos

Lunaria es una tienda de ropa en línea construida con **microservicios**. Cada servicio es un programa Node.js en su propio contenedor Docker y tiene **su propia base de datos** (PostgreSQL, Redis o MongoDB): ningún servicio lee la base de otro, se comunican por HTTP interno y por un bus de eventos. El cliente compra con tarjetas simuladas, el administrador prepara y despacha los pedidos con repartidores que se ven en un mapa en vivo, y los dos conversan por un chat tipo WhatsApp. Los avisos llegan sin recargar gracias a WebSocket (Socket.IO). Los logs no se ven en la tienda: se consultan en una consola de administración aparte.

## Los 15 contenedores

| Contenedor | Puerto | Qué hace | Base que usa |
|---|---|---|---|
| `frontend` | **5173** (publicado) | La tienda y el panel del administrador (React + nginx) | — (la bolsa vive en el navegador) |
| `admin-console` | **5175** (publicado) | Consola de logs, solo administradores (React + nginx) | — |
| `api-gateway` | **3000** (publicado) | Única puerta de entrada de la tienda: envía cada ruta al servicio que corresponde | — |
| `auth` | 3001 | Cuentas, roles, inicio de sesión, JWT y Google | `auth-db`, `auth-redis` |
| `catalog` | 3002 | Productos, fotos, categorías, tallas y colores | `catalog-db`, `catalog-redis` |
| `sales` | 3003 | Stock, pagos simulados, pedidos, entregas, repartidores, rutas, avisos y mensajes | `sales-db`; publica en `event-bus` |
| `realtime` | 3005 | WebSockets (Socket.IO): entrega los avisos en vivo a cada navegador | escucha `event-bus` |
| `observability` | 3004 | Junta los logs de todos los servicios y los consulta para la consola | `logs-db` |
| `auth-db` | 5432 interno (5433 en tu PC) | PostgreSQL 17: usuarios, roles, direcciones, sesiones cerradas, auditoría | de Auth |
| `auth-redis` | 6379 interno | Redis 8: intentos de inicio de sesión | de Auth |
| `catalog-db` | 5432 interno (5434 en tu PC) | PostgreSQL 17: categorías, productos, variantes | de Catalog |
| `catalog-redis` | 6379 interno | Redis 8: caché del catálogo | de Catalog |
| `sales-db` | 5432 interno (5435 en tu PC) | PostgreSQL 17: inventario, pedidos, pagos, entregas, mensajes | de Sales |
| `event-bus` | 6379 interno | Redis 8 pub/sub: lleva los avisos de Sales a Realtime | de Sales → Realtime |
| `logs-db` | 27017 interno (27018 en tu PC) | MongoDB 8: logs como documentos | de Observability |

Los puertos "en tu PC" de las bases solo se abren (en `127.0.0.1`) cuando se levanta con `compose.dbeaver.yaml`. El Gateway envía `/api/auth` y `/api/usuarios` a Auth, `/api/productos` y `/api/categorias` a Catalog, `/api/pedidos`, `/api/inventario`, `/api/pagos`, `/api/repartos`, `/api/mensajes` y `/api/avisos` a Sales, y `/socket.io/` a Realtime. **No publica `/api/logs`**: los logs solo se consultan desde la consola en `5175`.

El catálogo está separado por público (`hombre`, `mujer`, `ninos` o `unisex`), con el menú Mujer · Hombre · Niños. Las fotos están en `imagenes/productos/<publico>/` y sus licencias en [imagenes/productos/CREDITOS.md](imagenes/productos/CREDITOS.md).

## Cómo levantarlo

Necesitas Docker Desktop abierto (contenedores Linux). Todos los comandos son de **PowerShell** y se ejecutan desde la raíz del repositorio.

```powershell
git clone https://github.com/Diegoddmp/tienda-ropa-distribuidos.git
Set-Location tienda-ropa-distribuidos
```

1. **Crea el `.env`** a partir del ejemplo y completa las contraseñas vacías (`AUTH_DB_PASSWORD`, `CATALOG_DB_PASSWORD`, `SALES_DB_PASSWORD`, `INTERNAL_TOKEN`, `JWT_SECRET` de mínimo 32 caracteres, las de Redis y MongoDB). Si falta una, Docker no arranca y dice cuál. `GOOGLE_CLIENT_ID` ya viene puesto y es opcional: sin él solo deja de funcionar «Continuar con Google». El comando para generarlas está dentro de `.env.example`.

   ```powershell
   if (-not (Test-Path -LiteralPath '.env')) { Copy-Item -LiteralPath '.env.example' -Destination '.env' }
   notepad.exe .env
   ```

2. **Levanta los 15 contenedores** (la primera vez tarda unos minutos):

   ```powershell
   docker compose -f compose.yaml -f compose.dbeaver.yaml up -d --build --wait
   docker compose ps
   ```

3. **Abre:**

   | Qué | Dirección |
   |---|---|
   | Tienda (clientes y administrador) | http://localhost:5173 |
   | API (Gateway) y Socket.IO | http://localhost:3000 |
   | Consola de logs (solo administradores, otra ventana) | http://localhost:5175 |

4. **Crea los usuarios y los datos.** Las bases empiezan limpias: no hay ningún usuario (ni siquiera el administrador) ni productos. Lo más rápido en un clon nuevo es cargar los datos ficticios:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/cargar-datos-prueba.ps1
   ```

   Crea el administrador `admin@tienda.test`, los clientes `ana@tienda.test` y `luis@tienda.test` (clave `Prueba123!`, solo para pruebas), 62 productos con foto (12 variantes con stock para comprar) y pedidos de ejemplo. Si prefieres tus propias cuentas y cargar tú los productos, sigue la opción A de [Conexiones · Usuarios y datos de prueba](docs/CONEXIONES.md#2-usuarios-y-datos-de-prueba).

Cada servicio aplica sus migraciones al arrancar y siembra los roles, las categorías y los repartidores. Para conectarse a las bases, sigue [Conexiones](docs/CONEXIONES.md); para probar todo paso a paso, [Pruebas manuales](docs/PRUEBAS_MANUALES.md). Para apagar: `docker compose stop` (conserva todo) o `docker compose down` (borra los contenedores, conserva los datos).

**Sin Docker.** También se puede ejecutar cada servicio con Node.js 24 en una terminal propia (Auth, Catalog y Sales necesitan PostgreSQL; sin `REDIS_URL` Auth y Catalog usan memoria y sin `MONGO_URL` Observability lee los archivos de log). Los comandos están en [Arquitectura · Ejecutar en local sin Docker](docs/ARQUITECTURA.md#ejecutar-en-local-sin-docker).

## Las tres bases Redis

| Redis | Servicio | Qué hace | Qué guarda | Dura | Si se cae |
|---|---|---|---|---|---|
| `auth-redis` | Auth | Cuenta los intentos fallidos de inicio de sesión para frenar a quien prueba contraseñas | `auth:login:cuenta:<correo>` (límite 8) y `auth:login:ip:<ip>` (límite 30) | 60 s | El login sigue; los intentos se cuentan en la memoria del servicio |
| `catalog-redis` | Catalog | Copia (caché) del catálogo para que la tienda cargue rápido sin ir siempre a PostgreSQL | `catalog:productos:publicos`, `catalog:productos:detalle:<id>`, `catalog:categorias:lista` | 60 s o hasta que el admin edite | Todo sigue igual, un poco más lento (lee de PostgreSQL) |
| `event-bus` | Sales → Realtime | El "cartero": lleva los avisos de Sales a Realtime, que los envía por WebSocket a cada navegador | Nada: solo pasa mensajes por el canal `tienda:tiempo-real` | No guarda | Se sigue vendiendo; los cambios aparecen al recargar |

**En una frase:** `auth-redis` = seguridad; `catalog-redis` = velocidad; `event-bus` = tiempo real (campana, mapa del repartidor y chat sin recargar).

Ninguno guarda datos permanentes (eso está en PostgreSQL): **si un Redis cae, la tienda no se cae**.

**event-bus y WebSocket no son lo mismo: son dos partes de la misma cadena.** `event-bus` es Redis pub/sub y conecta **servidor con servidor** (Sales con Realtime). WebSocket (Socket.IO) conecta **servidor con navegador** (Realtime con cada pestaña abierta):

```
Sales ──PUBLISH──► event-bus ──SUBSCRIBE──► Realtime ══WebSocket══► navegador
```

**Cómo entrar a cada uno** (la contraseña se toma del propio contenedor, no hace falta escribirla):

```powershell
docker compose exec auth-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'
docker compose exec catalog-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'
docker compose exec event-bus sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'
```

Dentro, qué escribir (`exit` para salir):

| Comando | Para qué |
|---|---|
| `KEYS *` | Ver las claves guardadas (en `event-bus` siempre sale vacío: no guarda nada) |
| `GET <clave>` | Ver el valor: el número de intentos o el JSON del catálogo |
| `TTL <clave>` | Segundos que le quedan antes de borrarse sola (máximo 60) |
| `SUBSCRIBE tienda:tiempo-real` | Solo en `event-bus`: escuchar los avisos que pasan (Ctrl+C para salir) |

El paso a paso de cada Redis está en [Conexiones · 3.4 Redis](docs/CONEXIONES.md#34-redis-auth-redis-catalog-redis-y-event-bus); qué pasa al apagarlos, en [Pruebas manuales · 3](docs/PRUEBAS_MANUALES.md#3-caídas-de-servicios-y-bases).

## Documentación

Léela en este orden:

| # | Documento | Qué tiene |
|---|---|---|
| 1 | [Arquitectura](docs/ARQUITECTURA.md) | Cómo funciona todo: cada servicio y cada base (qué es, qué guarda y qué pasa si se cae), el recorrido de una compra, diagramas, modelo de datos, estructura del repositorio, SOLID, patrones y ejecución sin Docker |
| 2 | [Seguridad](docs/SEGURIDAD.md) | Inicio de sesión, JWT, roles y permisos, matriz de permisos por ruta, Socket.IO y transacciones |
| 3 | [Pagos simulados](docs/PAGOS_SIMULADOS.md) | Flujo del pago con tarjeta de prueba y sus endpoints |
| 4 | [Errores HTTP](docs/ERRORES_HTTP.md) | El formato de error común a todos los servicios |
| 5 | [Logs y observabilidad](docs/LOGS_Y_OBSERVABILIDAD.md) | Logs de cada servicio, cómo llegan a MongoDB y la consola de administración |
| 6 | [Conexiones](docs/CONEXIONES.md) | Levantar la tienda, cuentas y datos de prueba, conectarse a cada base (terminal, DBeaver, Compass, Redis) y problemas frecuentes |
| 7 | [Pruebas manuales](docs/PRUEBAS_MANUALES.md) | Plan de 19 pasos, pruebas detalladas (login, compra, repartos, mensajes…), caídas de cada servicio y base, y pruebas automáticas |
| 8 | [Trabajo colaborativo](docs/TRABAJO_COLABORATIVO.md) | Quién hace qué en el equipo |
| — | [Créditos de las fotos](imagenes/productos/CREDITOS.md) | Autor, licencia y fuente de cada foto del catálogo |
| — | `docs/postman/` | Colección de Postman para probar la API |
