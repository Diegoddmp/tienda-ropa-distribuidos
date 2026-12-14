# Respaldo y restauración de PostgreSQL en Docker Compose

La base de Windows es el origen y permanece separada de Compose. Para ensayar el procedimiento, usa un respaldo con datos de prueba y un proyecto Compose nuevo. La copia activada en la etapa 7 tiene sus propios [comandos de arranque y reversión](OPERACION_MIGRADA.md).

En una instalación nueva no hace falta restaurar nada: cada servicio crea sus tablas con sus migraciones. Para restaurar, usa `compose.restore.yaml` junto con `compose.yaml`. Con el perfil `separacion`, la variante de restauración agrega el servicio `legacy-db`, que usa el volumen `postgres_data` sin scripts de inicialización: PostgreSQL crea una base vacía y `pg_restore` es quien crea los objetos de la tienda. Este procedimiento respalda y restaura la **base única** de la arquitectura anterior; después, sus datos se pasan a las tres bases por servicio con la [separación de bases](SEPARACION_BASES.md). Las bases por servicio (`auth-db`, `catalog-db`, `sales-db`) se respaldan igual, cada una con su usuario y su base. [Inicialización de la imagen oficial](https://github.com/docker-library/docs/blob/master/postgres/README.md) · [Fusión de archivos Compose](https://docs.docker.com/reference/compose-file/merge/)

## 1. Generar el respaldo con PostgreSQL 17

Desde la raíz del repositorio, define el origen y genera un archivo de formato personalizado en tu perfil local. `pg_dump` pide la contraseña de forma interactiva. El archivo de respaldo contiene los datos de la base de origen y debe conservarse en una carpeta privada fuera del repositorio. [Documentación de pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html)

```powershell
$pgBin = 'C:\Program Files\PostgreSQL\17\bin'
$origenHost = 'localhost'
$origenPuerto = '5432'
$origenUsuario = Read-Host 'Usuario de PostgreSQL del origen'
$origenBase = Read-Host 'Nombre de la base de origen'
$respaldoDir = Join-Path $env:LOCALAPPDATA 'TiendaRopa\RespaldoPostgreSQL'
New-Item -ItemType Directory -Path $respaldoDir -Force | Out-Null
$marca = Get-Date -Format 'yyyyMMdd-HHmmss'
$respaldo = Join-Path $respaldoDir "tienda-$marca.dump"

& (Join-Path $pgBin 'pg_dump.exe') --host $origenHost --port $origenPuerto --username $origenUsuario --dbname $origenBase --password --format=custom --file $respaldo
if ($LASTEXITCODE -ne 0) { throw 'Falló el respaldo. Detén el procedimiento.' }

& (Join-Path $pgBin 'pg_restore.exe') --list $respaldo
if ($LASTEXITCODE -ne 0) { throw 'No se pudo leer el índice del respaldo.' }
```

El catálogo del respaldo debe incluir las tablas, los datos y las entradas de secuencias. Para comparar el origen con la restauración, ejecuta la verificación siguiente con las escrituras de la aplicación en pausa durante el respaldo y la toma de la referencia.

```powershell
$env:PGCLIENTENCODING = 'UTF8'
$verificacion = (Resolve-Path 'database/verificar_restauracion.sql').Path
$referencia = Join-Path $respaldoDir "verificacion-$marca.txt"
& (Join-Path $pgBin 'psql.exe') -X -qAt --host $origenHost --port $origenPuerto --username $origenUsuario --dbname $origenBase --password -v ON_ERROR_STOP=1 -f $verificacion -o $referencia
if ($LASTEXITCODE -ne 0) { throw 'Falló la verificación de solo lectura del origen.' }
```

## 2. Restaurar en un proyecto nuevo

Ten un `.env` de Compose preparado y usa el mismo usuario y base de destino que figuran en ese archivo. Para el ensayo, apunta `$respaldo` a un archivo de prueba. El nombre aleatorio del proyecto crea su propio volumen y evita reutilizar el de la aplicación.

```powershell
$destinoUsuario = Read-Host 'POSTGRES_USER del .env de Compose'
$destinoBase = Read-Host 'POSTGRES_DB del .env de Compose'
$proyecto = 'tienda-restore-' + [guid]::NewGuid().ToString('N').Substring(0, 12)
$restauracion = @('compose', '--env-file', (Resolve-Path '.env').Path, '-p', $proyecto, '-f', 'compose.yaml', '-f', 'compose.restore.yaml', '--profile', 'separacion')

docker @restauracion config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Configuración de restauración inválida.' }
docker @restauracion up -d --wait legacy-db
if ($LASTEXITCODE -ne 0) { throw 'El PostgreSQL heredado de destino no está listo.' }

$objetos = docker @restauracion exec -T legacy-db psql -X -qAt -v ON_ERROR_STOP=1 -U $destinoUsuario -d $destinoBase -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'"
if ($LASTEXITCODE -ne 0 -or "$objetos" -ne '0') { throw 'El destino debe tener el esquema public vacío.' }

docker @restauracion cp $respaldo 'legacy-db:/tmp/tienda-restauracion.dump'
if ($LASTEXITCODE -ne 0) { throw 'No se pudo copiar el respaldo al destino.' }
docker @restauracion exec -T legacy-db pg_restore -U $destinoUsuario -d $destinoBase --single-transaction --exit-on-error --no-owner --no-privileges /tmp/tienda-restauracion.dump
if ($LASTEXITCODE -ne 0) { throw 'Falló la restauración. Revisa el error antes de continuar.' }
```

La restauración se ejecuta en una transacción. Los objetos adoptan el propietario del destino y los permisos específicos de los roles del origen se excluyen. La misma base de destino debe conservarse en su volumen y arrancarse con el mismo nombre de proyecto. [Documentación de pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html)

## 3. Comparar y detener

La consulta de verificación compara conteos por tabla, definiciones de claves foráneas, posiciones de las secuencias y el stock de cada variante. Para confirmar también el contenido de la aplicación, revisa productos, inventario y pedidos con la API del proyecto restaurado usando datos de prueba. Los puertos `5173` y `3000` deben estar libres para levantar una segunda copia completa.

```powershell
docker @restauracion cp $verificacion 'legacy-db:/tmp/verificar_restauracion.sql'
if ($LASTEXITCODE -ne 0) { throw 'No se pudo copiar la consulta de verificación.' }
$restaurado = docker @restauracion exec -T legacy-db psql -X -qAt -v ON_ERROR_STOP=1 -U $destinoUsuario -d $destinoBase -f /tmp/verificar_restauracion.sql
if ($LASTEXITCODE -ne 0) { throw 'La verificación del destino falló.' }
$diferencias = Compare-Object (Get-Content -Encoding UTF8 -LiteralPath $referencia) $restaurado
if ($diferencias) {
    $diferencias
    throw 'El resultado del destino difiere del origen.'
}
```

Con los puertos publicados libres, separa los datos en las tres bases ([separación de bases](SEPARACION_BASES.md)) y luego inicia el ensayo completo y verifica la API con el mismo proyecto.

```powershell
docker @restauracion run --rm --build separar-bases
if ($LASTEXITCODE -ne 0) { throw 'La separación falló.' }
docker @restauracion up -d --build --wait
if ($LASTEXITCODE -ne 0) { throw 'El proyecto restaurado no quedó listo.' }
Invoke-RestMethod 'http://localhost:3000/health/ready'
Invoke-RestMethod 'http://localhost:3000/api/productos'
Invoke-RestMethod 'http://localhost:3000/api/inventario'
Invoke-RestMethod 'http://localhost:3000/api/pedidos'
docker @restauracion stop
```

Si solo ejecutas la verificación de PostgreSQL, puedes usar `docker @restauracion stop` al terminar. Esta orden conserva el volumen del ensayo para inspecciones posteriores.
