# Sube de una sola vez todas las fotos de una carpeta al catalogo.
# Cada foto debe empezar con el numero del producto: 1001.jpg, 1002-jean.png, 1005_gorra.webp ...
# Copia cada foto a imagenes/productos/<publico>/ (hombre, mujer, ninos o unisex, segun el producto;
# la tienda la sirve en /img/productos/<publico>/...) y guarda su ruta en
# productos.imagen_url de catalog-db, todo en una sola transaccion. No hay que reconstruir la tienda.
# Uso, desde la raiz del repositorio con la tienda levantada:
#   powershell -ExecutionPolicy Bypass -File scripts/subir-imagenes.ps1                         (abre una ventana para elegir la carpeta)
#   powershell -ExecutionPolicy Bypass -File scripts/subir-imagenes.ps1 -Carpeta "C:\ruta\a\mis\fotos"
# Formatos: jpg, jpeg, png, webp, svg. Tamano maximo por foto: 5 MB.
# (Este archivo usa solo caracteres ASCII para que Windows PowerShell 5.1 lo lea bien.)
param(
    [string]$Carpeta,
    [string]$Proyecto = 'tienda-ropa'
)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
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
function Invoke-Catalogo([string]$sql) {
    # psql usa las credenciales del propio contenedor. El SQL solo lleva valores armados aqui
    # (ids enteros, extensiones de una lista fija y un numero), nunca texto libre del usuario.
    $salida = $sql | docker compose -p $Proyecto exec -T catalog-db sh -c 'PGCLIENTENCODING=UTF8 psql -X -q -t -A -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo consultar catalog-db. La tienda esta levantada?' }
    if ($sql -match '^\s*(UPDATE|INSERT|DELETE|BEGIN)') { Clear-CacheCatalogo }
    return $salida
}

if (-not $Carpeta) {
    Add-Type -AssemblyName System.Windows.Forms
    $dialogo = New-Object System.Windows.Forms.FolderBrowserDialog
    $dialogo.Description = 'Elige la carpeta con las fotos (cada una nombrada con el numero del producto: 1001.jpg, 1002.png...)'
    $dialogo.SelectedPath = [Environment]::GetFolderPath('MyPictures')
    if ($dialogo.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) { throw 'No elegiste ninguna carpeta.' }
    $Carpeta = $dialogo.SelectedPath
}
$Carpeta = $Carpeta.Trim().Trim('"')
if (-not (Test-Path -LiteralPath $Carpeta -PathType Container)) { throw "No existe la carpeta '$Carpeta'." }

# Productos que existen: id -> nombre, e id -> publico (decide la carpeta de la foto)
$productos = @{}
$publicos = @{}
foreach ($fila in (Invoke-Catalogo 'SELECT id, publico, nombre FROM productos;')) {
    if ($fila -match '^(\d+)\|(hombre|mujer|ninos|unisex)\|(.*)$') {
        $productos[[int]$Matches[1]] = $Matches[3]
        $publicos[[int]$Matches[1]] = $Matches[2]
    }
}

$extensiones = @('.jpg', '.jpeg', '.png', '.webp', '.svg')
$elegidas = @{}
$omitidas = @()
foreach ($foto in (Get-ChildItem -LiteralPath $Carpeta -File | Sort-Object Name)) {
    $extension = $foto.Extension.ToLowerInvariant()
    if ($extensiones -notcontains $extension) { $omitidas += "$($foto.Name): no es una imagen admitida"; continue }
    if ($foto.BaseName -notmatch '^(\d{1,9})(\D|$)') { $omitidas += "$($foto.Name): el nombre no empieza con el numero del producto"; continue }
    $id = [int]$Matches[1]
    if (-not $productos.ContainsKey($id)) { $omitidas += "$($foto.Name): no existe el producto $id"; continue }
    if ($foto.Length -gt 5MB) { $omitidas += "$($foto.Name): pesa mas de 5 MB"; continue }
    if ($elegidas.ContainsKey($id)) { $omitidas += "$($foto.Name): ya hay otra foto para el producto $id ($($elegidas[$id].Name))"; continue }
    $elegidas[$id] = $foto
}

if ($elegidas.Count -eq 0) {
    $omitidas | ForEach-Object { Write-Host "  - $_" -ForegroundColor Yellow }
    throw 'No hay ninguna foto para subir. Nombra cada foto con el numero del producto, por ejemplo 1001.jpg'
}

# Copiar las fotos y armar un solo UPDATE por transaccion.
$destino = Join-Path $raiz 'imagenes\productos'
$version = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$sql = "BEGIN;`n"
$rutas = @{}
foreach ($id in ($elegidas.Keys | Sort-Object)) {
    $foto = $elegidas[$id]
    $nombreArchivo = "producto-$id$($foto.Extension.ToLowerInvariant())"
    $publico = $publicos[$id]
    $carpeta = Join-Path $destino $publico
    New-Item -ItemType Directory -Force -Path $carpeta | Out-Null
    # Borra la foto anterior del producto, este en la carpeta que este (por si cambio de publico).
    Get-ChildItem -LiteralPath $destino -Recurse -File -Filter "producto-$id.*" | Remove-Item -Confirm:$false
    Copy-Item -LiteralPath $foto.FullName -Destination (Join-Path $carpeta $nombreArchivo)
    $rutas[$id] = "/img/productos/$publico/${nombreArchivo}?v=$version"
    $sql += "UPDATE productos SET imagen_url = '$($rutas[$id])' WHERE id = $id;`n"
}
$sql += "COMMIT;`n"
Invoke-Catalogo $sql | Out-Null

foreach ($id in ($rutas.Keys | Sort-Object)) {
    Write-Host ("  OK  {0} {1} <- {2}" -f $id, $productos[$id], $elegidas[$id].Name) -ForegroundColor Green
}
foreach ($motivo in $omitidas) { Write-Host "  --  $motivo" -ForegroundColor Yellow }
Write-Host "`n$($rutas.Count) fotos subidas, $($omitidas.Count) omitidas. Recarga http://localhost:5173 para verlas."
