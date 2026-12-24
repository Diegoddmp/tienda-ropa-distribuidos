# Pone una foto a un producto del catalogo.
# Copia el archivo a imagenes/productos/<publico>/ (hombre, mujer, ninos o unisex, segun el producto;
# la tienda lo sirve en /img/productos/<publico>/...) y guarda esa
# ruta en productos.imagen_url de catalog-db. La foto se ve al recargar la tienda; no hay que reconstruir.
# Uso, desde la raiz del repositorio con la tienda levantada:
#   powershell -ExecutionPolicy Bypass -File scripts/asignar-imagen.ps1 -Producto 1001        (abre una ventana para elegir la foto)
#   powershell -ExecutionPolicy Bypass -File scripts/asignar-imagen.ps1 -Producto 1001 -Archivo "C:\ruta\a\tu\foto.jpg"
#   powershell -ExecutionPolicy Bypass -File scripts/asignar-imagen.ps1 -Producto 1001 -Quitar
# Formatos: jpg, jpeg, png, webp, svg. Tamano maximo: 5 MB.
# (Este archivo usa solo caracteres ASCII para que Windows PowerShell 5.1 lo lea bien.)
param(
    [Parameter(Mandatory = $true)][int]$Producto,
    [string]$Archivo,
    [switch]$Quitar,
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
    # (id entero, extension de una lista fija y un numero), nunca texto libre del usuario.
    $salida = $sql | docker compose -p $Proyecto exec -T catalog-db sh -c 'PGCLIENTENCODING=UTF8 psql -X -q -t -A -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo consultar catalog-db. La tienda esta levantada?' }
    if ($sql -match '^\s*(UPDATE|INSERT|DELETE|BEGIN)') { Clear-CacheCatalogo }
    return $salida
}

$nombre = Invoke-Catalogo "SELECT nombre FROM productos WHERE id = $Producto;"
if (-not $nombre) { throw "No existe el producto $Producto." }
# El publico decide la carpeta. Solo se aceptan los valores que permite la base.
$publico = (Invoke-Catalogo "SELECT publico FROM productos WHERE id = $Producto;" | Out-String).Trim()
if (@('hombre', 'mujer', 'ninos', 'unisex') -notcontains $publico) { $publico = 'unisex' }

if ($Quitar) {
    Invoke-Catalogo "UPDATE productos SET imagen_url = NULL WHERE id = $Producto;" | Out-Null
    Write-Host "Producto $Producto ($nombre) quedo sin imagen." -ForegroundColor Green
    return
}

if (-not $Archivo) {
    # Sin -Archivo se abre la ventana de Windows para elegir la foto.
    Add-Type -AssemblyName System.Windows.Forms
    $dialogo = New-Object System.Windows.Forms.OpenFileDialog
    $dialogo.Title = "Elige la foto para el producto $Producto ($nombre)"
    $dialogo.Filter = 'Imagenes (*.jpg;*.jpeg;*.png;*.webp;*.svg)|*.jpg;*.jpeg;*.png;*.webp;*.svg'
    $dialogo.InitialDirectory = [Environment]::GetFolderPath('MyPictures')
    if ($dialogo.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) { throw 'No elegiste ninguna foto.' }
    $Archivo = $dialogo.FileName
}
$Archivo = $Archivo.Trim().Trim('"')
if (-not (Test-Path -LiteralPath $Archivo -PathType Leaf)) {
    throw ("No existe el archivo '$Archivo'. Pon la ruta de una foto que si exista en tu PC. " +
        "Tip: en el Explorador haz clic derecho sobre la foto > 'Copiar como ruta de acceso' y pegala despues de -Archivo.")
}
$origen = Get-Item -LiteralPath $Archivo
$extension = $origen.Extension.ToLowerInvariant()
if (@('.jpg', '.jpeg', '.png', '.webp', '.svg') -notcontains $extension) { throw "Formato no admitido: $extension" }
if ($origen.Length -gt 5MB) { throw 'La foto pesa mas de 5 MB: reducela antes de subirla.' }

# Nombre de archivo seguro y unico por producto: producto-1001.jpg
$destinoNombre = "producto-$Producto$extension"
$base = Join-Path $raiz 'imagenes\productos'
$carpeta = Join-Path $base $publico
New-Item -ItemType Directory -Force -Path $carpeta | Out-Null
# Borra la foto anterior del producto, este en la carpeta que este (por si cambio de publico).
Get-ChildItem -LiteralPath $base -Recurse -File -Filter "producto-$Producto.*" | Remove-Item -Confirm:$false
Copy-Item -LiteralPath $origen.FullName -Destination (Join-Path $carpeta $destinoNombre)

# ?v= cambia en cada carga para que el navegador no muestre la foto anterior guardada en cache.
$ruta = "/img/productos/$publico/${destinoNombre}?v=$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())"
Invoke-Catalogo "UPDATE productos SET imagen_url = '$ruta' WHERE id = $Producto;" | Out-Null
Write-Host "Producto $Producto ($nombre) -> $ruta" -ForegroundColor Green
Write-Host 'Recarga http://localhost:5173 para verla.'
