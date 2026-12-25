# Carga datos FICTICIOS de prueba en las tres bases (auth-db, catalog-db, sales-db).
# Uso, desde la raiz del repositorio con la tienda levantada (docker compose up -d --build --wait):
#   powershell -ExecutionPolicy Bypass -File scripts/cargar-datos-prueba.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/cargar-datos-prueba.ps1 -Proyecto otro-proyecto
# Se puede ejecutar varias veces: no duplica datos. Cuentas: admin@tienda.test, ana@tienda.test,
# y luis@tienda.test, todas con la clave Prueba123!
# (Este archivo usa solo caracteres ASCII para que Windows PowerShell 5.1 lo lea bien.)
param(
    [string]$Proyecto = 'tienda-ropa'
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

# Windows PowerShell 5.1 envia texto a programas externos en ASCII: las tildes llegarian como '?'.
$utf8 = New-Object System.Text.UTF8Encoding $false
$OutputEncoding = $utf8
[Console]::OutputEncoding = $utf8

# catalog-redis guarda una cache de lecturas del catalogo (TTL de 60 s). Como este script escribe
# directo en catalog-db, se vacia esa cache para que la tienda muestre el cambio al recargar.
# Solo contiene cache: se reconstruye sola desde catalog-db. Si Redis no esta levantado, se ignora.
function Clear-CacheCatalogo {
    docker compose -p $Proyecto exec -T catalog-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning FLUSHDB' | Out-Null
    if ($LASTEXITCODE -ne 0) { Write-Host 'Aviso: no se pudo vaciar la cache de catalog-redis; los cambios se veran en maximo 60 s.' -ForegroundColor Yellow }
}
$bases = @(
    @{ Servicio = 'auth-db';    Archivo = 'database/datos-prueba/auth.sql' },
    @{ Servicio = 'catalog-db'; Archivo = 'database/datos-prueba/catalog.sql' },
    @{ Servicio = 'sales-db';   Archivo = 'database/datos-prueba/sales.sql' }
)

foreach ($base in $bases) {
    Write-Host "`n== $($base.Servicio) <- $($base.Archivo)" -ForegroundColor Cyan
    $sql = Get-Content -LiteralPath $base.Archivo -Raw -Encoding UTF8
    # psql usa las credenciales del propio contenedor (POSTGRES_USER y POSTGRES_DB).
    $sql | docker compose -p $Proyecto exec -T $base.Servicio sh -c 'PGCLIENTENCODING=UTF8 psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
    if ($LASTEXITCODE -ne 0) { throw "Fallo la carga en $($base.Servicio). Las bases anteriores ya quedaron cargadas." }
}

Clear-CacheCatalogo
Write-Host "`nDatos de prueba cargados. Abre http://localhost:5173" -ForegroundColor Green
Write-Host 'Cuentas: admin@tienda.test (administrador), ana@tienda.test y luis@tienda.test (clientes). Clave: Prueba123!'
