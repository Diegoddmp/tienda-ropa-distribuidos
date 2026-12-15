# Una base de datos por servicio

## Distribución

| Servicio | Contenedor de base | Base / usuario | Tablas | Red privada |
|---|---|---|---|---|
| Auth | `auth-db` | `auth_db` / `auth_user` | roles, usuarios, direcciones, auditoria_eventos | `auth_data` |
| Catalog | `catalog-db` | `catalog_db` / `catalog_user` | categorias, productos, variantes_producto | `catalog_data` |
| Sales | `sales-db` | `sales_db` / `sales_user` | inventario, pedidos, detalle_pedido, historial_estado_pedido, movimientos_inventario, pagos, carritos, carrito_detalle, notificaciones, eventos_outbox | `sales_data` |

Cada base tiene su propio contenedor `postgres:17-bookworm`, volumen (`auth_db_data`, `catalog_db_data`, `sales_db_data`), usuario y contraseña (`*_DB_PASSWORD` en `.env`). Cada red `*_data` es `internal` y solo la comparten la base y su servicio, así que Catalog no puede abrir una conexión a `sales-db` ni Sales a `auth-db`. Ninguna base publica puertos.

**El stock pertenece a Sales** (tabla `inventario`). Así la compra descuenta stock, crea el pedido y registra el pago en una sola transacción local, sin transacciones distribuidas. Entre bases no hay llaves foráneas: `usuario_id` y `variante_id` en Sales son referencias lógicas que se validan por API.

## Comunicación interna

Los servicios se llaman por HTTP en la red `internal` con el encabezado `X-Internal-Token` (`INTERNAL_TOKEN`, mínimo 32 caracteres). El Gateway solo reenvía `/api/*`, de modo que `/internal/*` no es accesible desde fuera.

| Llamada | Uso |
|---|---|
| Sales → `GET catalog:3002/internal/variantes?ids=1,2` | Nombre, precio vigente, talla, color y estado de cada variante al calcular el total del checkout. |
| Catalog → `GET sales:3003/internal/inventario?variantes=1,2` | Stock para el listado de productos. |
| Catalog → `POST sales:3003/internal/inventario` | Stock inicial idempotente y un movimiento `INGRESO` por variante con stock. |

Si Sales no responde, el catálogo sigue en `200` con `stock: null` y el encabezado `X-Stock-Disponible: false`; la tienda muestra un aviso. Si Catalog no responde durante un checkout, Sales devuelve `502` o `504` sin cobrar.

## Recuperación de altas de inventario

Catalog confirma el producto o la variante y su trabajo de sincronización en la misma transacción. Las altas pendientes permanecen fuera de venta. Una petición puede devolver `202` si Sales no responde. El trabajo permanece en `altas_inventario` y se reintenta también tras reiniciar Catalog. Sales consume el alta por ID de variante y conserva el stock si ya la había aplicado. Catalog publica la variante después de recibir la confirmación y solicita una actualización en tiempo real. Si hay una inconsistencia persistente, consulta esa tabla y el evento `inventory_sync_pending`.

## Migraciones

Cada servicio aplica al arrancar los archivos `services/<servicio>/migrations/NNN_*.sql` pendientes, en orden, cada uno en su transacción y registrado en `schema_migrations`. Un bloqueo consultivo evita que dos réplicas migren a la vez. Una base nueva queda lista con solo `docker compose up`; ya no se usan `database/schema_final.sql` ni `database/seed.sql`, que se conservan como referencia del esquema anterior.

## Separar una base única restaurada

`compose.restore.yaml` (perfil `separacion`) agrega:

- `legacy-db`: monta el volumen `<proyecto>_postgres_data` de la arquitectura anterior, sin puertos y en su propia red interna.
- `separar-bases`: ejecuta `scripts/separar-bases.cjs` con la imagen de Sales.

El script:

1. Lee el origen en una transacción `REPEATABLE READ READ ONLY`: nunca escribe en él.
2. Aplica las migraciones a las tres bases destino.
3. **Se detiene sin copiar nada** si alguna base destino ya tiene datos (salvo roles y categorías sembrados, que se reemplazan por los del origen).
4. Copia las tablas conservando los ids, pasa `variantes_producto.stock` a `inventario` y ajusta las secuencias.
5. Compara conteos por tabla, variantes, stock total, total vendido y número de administradores. Solo si todo coincide confirma las tres bases; si no, las deshace.

`--dry-run` hace todo el trabajo y la verificación y al final deshace los datos (las tablas vacías creadas por las migraciones quedan).

> Las tres confirmaciones finales son consecutivas, no atómicas entre bases. Si una fallara a mitad (por ejemplo, se cae un contenedor justo en ese instante), el script avisa y un nuevo intento se negará porque ya hay datos. En ese caso, recrea los volúmenes destino de ese proyecto y repite.

### Procedimiento (con el `.env` del proyecto restaurado)

El `.env` debe tener `POSTGRES_USER`, `POSTGRES_DB` y `POSTGRES_PASSWORD` de la base heredada, además de las variables nuevas de `.env.example`. **Antes de usarlo con datos reales, haz un respaldo** ([procedimiento de PostgreSQL](POSTGRES_DOCKER.md)) y pon en pausa las escrituras.

```powershell
$proyecto = 'tienda-ropa-migrada'   # proyecto cuyo volumen <proyecto>_postgres_data contiene la base única
$separacion = @('compose', '-p', $proyecto, '-f', 'compose.yaml', '-f', 'compose.restore.yaml', '--profile', 'separacion')

docker @separacion config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Configuración inválida.' }

docker @separacion run --rm --build separar-bases --dry-run
if ($LASTEXITCODE -ne 0) { throw 'La simulación falló; no se cambió nada.' }

docker @separacion run --rm separar-bases
if ($LASTEXITCODE -ne 0) { throw 'La separación falló; revisa el mensaje.' }

docker @separacion stop legacy-db
docker compose -p $proyecto up -d --build --wait
Invoke-RestMethod 'http://localhost:3000/health/ready'
```

El volumen `<proyecto>_postgres_data` no se borra; queda como respaldo de la base única.

### Ensayo con datos ficticios

El script se probó en el proyecto aislado `tienda-separacion-test`, con `database/schema_final.sql`, `database/seed.sql` y datos ficticios (ids con huecos, una categoría extra, un pedido sin usuario del primer parcial). Resultados:

- La simulación (`--dry-run`) y la ejecución real copiaron 16 tablas y verificaron variantes 3/3, stock 12/12, total vendido 80.90/80.90 y administradores 1/1.
- Un segundo intento se detuvo con «Las bases destino ya tienen datos; no se copia nada».
- El origen no cambió (usuarios, stock y total iguales antes y después).
- Las secuencias continúan tras el mayor id (siguiente pedido 102, siguiente variante 21) y la categoría 42 conserva su id.
- Con Auth, Catalog y Sales arrancados sobre las bases separadas, `GET /api/productos` devolvió el stock tomado de Sales (`X-Stock-Disponible: true`).

Para repetir el ensayo, usa un nombre de proyecto nuevo y un `--env-file` propio con contraseñas aleatorias; así los volúmenes son independientes de cualquier tienda real.
