# Carga datos FICTICIOS de prueba en las tres bases (auth-db, catalog-db, sales-db).
# Uso, desde la raiz del repositorio con la tienda levantada (docker compose up -d --build --wait):
#   powershell -ExecutionPolicy Bypass -File scripts/cargar-datos-prueba.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/cargar-datos-prueba.ps1 -Proyecto otro-proyecto
# Se puede ejecutar varias veces: no duplica datos. Cuentas: admin@tienda.test, ana@tienda.test,
# luis@tienda.test, todas con la clave Prueba123!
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

Write-Host "`nDatos de prueba cargados. Abre http://localhost:5173" -ForegroundColor Green
Write-Host 'Cuentas: admin@tienda.test (administrador), ana@tienda.test y luis@tienda.test (clientes). Clave: Prueba123!'
