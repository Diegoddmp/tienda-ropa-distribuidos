# Demostracion en vivo: catalog-db (PostgreSQL) es la fuente de verdad y catalog-redis (Redis) es una cache.
# Cambia un precio DIRECTO en PostgreSQL (sin pasar por Catalog, asi la cache no se entera) y muestra que
# la tienda sigue respondiendo el precio viejo desde Redis hasta que la cache se vacia o vence (60 s).
# Al final deja el precio como estaba.
# Uso, desde la raiz del repositorio con la tienda levantada:
#   powershell -ExecutionPolicy Bypass -File scripts/demo-cache.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/demo-cache.ps1 -ProbarCaida    (ademas apaga Redis y muestra que la tienda sigue)
# (Este archivo usa solo caracteres ASCII para que Windows PowerShell 5.1 lo lea bien.)
param(
    [int]$Producto = 1001,
    [string]$Api = 'http://localhost:3000',
    [string]$Proyecto = 'tienda-ropa',
    [switch]$ProbarCaida,
    [switch]$SinPausas
)
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding $false
$OutputEncoding = $utf8
[Console]::OutputEncoding = $utf8
$clave = "catalog:productos:detalle:$Producto"

function Invoke-Redis([string]$comando) {
    # La contrasena se toma de la variable del propio contenedor; no se muestra.
    $salida = docker compose -p $Proyecto exec -T catalog-redis sh -c "redis-cli -a `"`$REDIS_PASSWORD`" --no-auth-warning $comando"
    if ($LASTEXITCODE -ne 0) { throw "No se pudo ejecutar '$comando' en catalog-redis." }
    return ($salida | Out-String).Trim()
}
function Invoke-Postgres([string]$sql) {
    $salida = $sql | docker compose -p $Proyecto exec -T catalog-db sh -c 'psql -X -q -t -A -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo consultar catalog-db. La tienda esta levantada?' }
    return ($salida | Out-String).Trim()
}
function Get-PrecioApi {
    $inicio = Get-Date
    $p = Invoke-RestMethod -Uri "$Api/api/productos/$Producto" -TimeoutSec 10
    $ms = [int]((Get-Date) - $inicio).TotalMilliseconds
    return @{ precio = $p.precio; nombre = $p.nombre; ms = $ms }
}
function Write-Paso([string]$texto) {
    Write-Host ''
    Write-Host $texto -ForegroundColor Cyan
}
function Wait-Paso {
    if (-not $SinPausas) { Read-Host '   (Enter para continuar)' | Out-Null }
}
function Write-Fila([string]$donde, [string]$valor, [string]$color = 'White') {
    Write-Host ('   {0,-34} {1}' -f $donde, $valor) -ForegroundColor $color
}

$original = Invoke-Postgres "SELECT precio FROM productos WHERE id = $Producto;"
if (-not $original) { throw "No existe el producto $Producto." }

try {
    Write-Paso '1) Vaciar la cache (FLUSHDB en catalog-redis)'
    Invoke-Redis 'FLUSHDB' | Out-Null
    Write-Fila 'Claves en catalog-redis:' "$(Invoke-Redis 'DBSIZE')"
    Wait-Paso

    Write-Paso '2) Primera lectura: NO esta en Redis -> Catalog consulta PostgreSQL y guarda en Redis'
    $r = Get-PrecioApi
    Write-Fila "Tienda (GET /api/productos/$Producto):" "$($r.nombre) = $($r.precio)  ($($r.ms) ms)"
    Write-Fila 'Clave creada en Redis:' "$(Invoke-Redis "EXISTS $clave") -> $clave"
    Write-Fila 'Segundos que le quedan (TTL):' "$(Invoke-Redis "TTL $clave")"
    Wait-Paso

    Write-Paso '3) Segunda lectura: SI esta en Redis -> PostgreSQL ni se entera'
    $r = Get-PrecioApi
    Write-Fila 'Tienda:' "$($r.precio)  ($($r.ms) ms)"
    Wait-Paso

    $nuevo = Invoke-Postgres "UPDATE productos SET precio = precio + 10 WHERE id = $Producto RETURNING precio;"
    Write-Paso '4) Cambiar el precio DIRECTO en PostgreSQL (+10), sin avisar a Catalog'
    Write-Fila 'catalog-db (PostgreSQL) dice:' $nuevo 'Yellow'
    Write-Fila 'catalog-redis (Redis) guarda:' ((Invoke-Redis "GET $clave" | ConvertFrom-Json).precio) 'Yellow'
    $r = Get-PrecioApi
    Write-Fila 'La tienda muestra:' "$($r.precio)   <- viene de Redis (copia de hace unos segundos)" 'Green'
    Wait-Paso

    Write-Paso '5) Borrar la clave de Redis (lo mismo que pasa al vencer los 60 s o al editar desde el panel)'
    Invoke-Redis "DEL $clave" | Out-Null
    $r = Get-PrecioApi
    Write-Fila 'La tienda muestra:' "$($r.precio)   <- volvio a leer PostgreSQL y relleno Redis" 'Green'
    Wait-Paso

    if ($ProbarCaida) {
        Write-Paso '6) Apagar catalog-redis: la tienda sigue funcionando leyendo solo PostgreSQL'
        docker compose -p $Proyecto stop catalog-redis | Out-Null
        $r = Get-PrecioApi
        Write-Fila 'Con Redis apagado, la tienda muestra:' "$($r.precio)  ($($r.ms) ms)" 'Green'
        Write-Host '   En los logs de catalog aparece dependency_unavailable (consola de administracion o docker compose logs catalog).'
        docker compose -p $Proyecto start catalog-redis | Out-Null
        Write-Fila 'catalog-redis encendido de nuevo.' ''
        Wait-Paso
    }
}
finally {
    # Dejar el precio y la cache como estaban, pase lo que pase.
    Invoke-Postgres "UPDATE productos SET precio = $original WHERE id = $Producto;" | Out-Null
    try { Invoke-Redis 'FLUSHDB' | Out-Null } catch { }
}

Write-Host ''
Write-Host "Listo. Precio restaurado a $original y cache vaciada." -ForegroundColor Green
Write-Host 'Conclusion: PostgreSQL guarda el dato (fuente de verdad); Redis solo guarda una copia temporal para leer rapido.'
