# Prueba funcional guiada de la tienda: los 15 contenedores, una compra casi real y caidas.
#
# Tu haces cada paso en el navegador (crear usuarios, comprar, despachar...) y el script
# comprueba en las bases y en la API que paso lo correcto. Al final apaga, uno por uno,
# cada servicio, cada base y cada Redis, mira como se degrada la tienda y que se recupere.
#
# Uso, desde la raiz del repositorio y con la tienda levantada (docker compose up -d --wait):
#   powershell -ExecutionPolicy Bypass -File scripts/prueba-funcional.ps1              # todo, paso a paso
#   powershell -ExecutionPolicy Bypass -File scripts/prueba-funcional.ps1 -Desde 4     # empezar en la etapa 4
#   powershell -ExecutionPolicy Bypass -File scripts/prueba-funcional.ps1 -Desde 8 -Hasta 9   # solo caidas
#   powershell -ExecutionPolicy Bypass -File scripts/prueba-funcional.ps1 -SinPausas   # solo lo automatico
#
# Etapas: 1 contenedores | 2 usuarios | 3 catalogo | 4 compra | 5 despacho y entrega en vivo
#         6 cancelacion | 7 logs | 8 caidas de servicios | 9 caidas de bases y Redis
#
# La contrasena del administrador se pide una vez y no se guarda. Para no escribirla:
#   $env:ADMIN_CORREO = 'admin@lunaria.com'; $env:ADMIN_PASSWORD = '...'
# El resultado queda en logs/prueba-funcional-<fecha>.txt (la carpeta logs/ no se sube a git).
# (Este archivo usa solo caracteres ASCII para que Windows PowerShell 5.1 lo lea bien.)
param(
    [string]$Proyecto = 'tienda-ropa',
    [string]$Api = 'http://localhost:3000',
    [string]$Tienda = 'http://localhost:5173',
    [string]$Consola = 'http://localhost:5175',
    [ValidateRange(1, 9)][int]$Desde = 1,
    [ValidateRange(1, 9)][int]$Hasta = 9,
    [switch]$SinPausas
)
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
Set-Location (Split-Path -Parent $PSScriptRoot)
$utf8 = New-Object System.Text.UTF8Encoding $false
$OutputEncoding = $utf8
[Console]::OutputEncoding = $utf8

$Servicios = @('frontend', 'admin-console', 'api-gateway', 'auth', 'catalog', 'sales', 'realtime', 'observability',
    'auth-db', 'catalog-db', 'sales-db', 'auth-redis', 'catalog-redis', 'event-bus', 'logs-db')
$script:Resultados = New-Object System.Collections.Generic.List[object]
$script:EtapaActual = ''
$script:TokenAdmin = $null
$script:LoginAdminFallo = $false
$script:PedidoId = $null

# ------------------------------------------------------------------ Pantalla y resultados

function Write-Etapa([int]$n, [string]$titulo, [string]$explica) {
    $script:EtapaActual = "$n. $titulo"
    $script:NumEtapa = $n
    $script:NumPaso = 0
    Write-Host ''
    Write-Host ('=' * 78) -ForegroundColor Cyan
    Write-Host " ETAPA $n de 9 - $titulo" -ForegroundColor Cyan
    if ($explica) { Write-Host " $explica" -ForegroundColor DarkCyan }
    Write-Host ('=' * 78) -ForegroundColor Cyan
}
# Cada paso: que se prueba, que haces tu, Enter, y el script comprueba.
function Start-Paso([string]$titulo, [string]$queSePrueba) {
    $script:NumPaso++
    Write-Host ''
    Write-Host ("  PASO {0}.{1}  {2}" -f $script:NumEtapa, $script:NumPaso, $titulo) -ForegroundColor White
    if ($queSePrueba) { Write-Host "     Que se prueba: $queSePrueba" -ForegroundColor DarkCyan }
}
function Write-Comprobando { Write-Host '     Comprobando en las bases y la API...' -ForegroundColor DarkGray }
function Write-Accion([string]$t) { Write-Host "  >> HAZ ESTO: $t" -ForegroundColor Yellow }
function Write-Paso([string]$t) { Write-Host "     - $t" -ForegroundColor Yellow }
function Write-Info([string]$t) { Write-Host "     $t" -ForegroundColor Gray }

function Add-Resultado([string]$nombre, $ok, [string]$detalle = '') {
    $estado = if ($null -eq $ok) { 'OMITIDA' } elseif ($ok) { 'OK' } else { 'FALLO' }
    $script:Resultados.Add([pscustomobject]@{ Etapa = $script:EtapaActual; Prueba = $nombre; Estado = $estado; Detalle = $detalle })
    $color = @{ OK = 'Green'; FALLO = 'Red'; OMITIDA = 'DarkYellow' }[$estado]
    $linea = '  [{0,-7}] {1}' -f $estado, $nombre
    if ($detalle) { $linea += "  ($detalle)" }
    Write-Host $linea -ForegroundColor $color
}

# Espera a que hagas un paso en el navegador. Devuelve $false si lo saltas (o con -SinPausas).
function Wait-Usuario([string]$cuando = 'Cuando termines') {
    if ($SinPausas) { return $false }
    $r = Read-Host "     $cuando, presiona Enter (o escribe s y Enter para saltar este paso)"
    if ("$r".Trim().ToLower() -eq 's') { return $false }
    Write-Comprobando
    return $true
}
# Lo que solo tu puedes ver en pantalla. Devuelve $true, $false o $null (con -SinPausas).
function Confirm-Usuario([string]$pregunta) {
    if ($SinPausas) { return $null }
    while ($true) {
        $r = "$(Read-Host "     $pregunta [s/n]")".Trim().ToLower()
        if ($r -eq 's') { return $true }
        if ($r -eq 'n') { return $false }
    }
}

# ------------------------------------------------------------------ Docker, bases y API

function Get-Contenedor([string]$s) {
    return (docker compose -p $Proyecto ps -a -q $s 2>$null | Select-Object -First 1)
}
function Get-Salud([string]$s) {
    $id = Get-Contenedor $s
    if (-not $id) { return 'no existe' }
    return "$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' $id)".Trim()
}
function Stop-Servicio([string]$s) { $id = Get-Contenedor $s; if ($id) { docker stop -t 10 $id | Out-Null } }
function Start-Servicio([string]$s) { $id = Get-Contenedor $s; if ($id) { docker start $id | Out-Null } }

# Espera a que los 15 contenedores esten sanos y el Gateway listo.
function Wait-Listo([int]$segundos = 150) {
    $fin = (Get-Date).AddSeconds($segundos)
    $mal = @()
    while ((Get-Date) -lt $fin) {
        $mal = @($Servicios | Where-Object { (Get-Salud $_) -ne 'healthy' })
        if ($mal.Count -eq 0 -and (Invoke-Api '/health/ready').Status -eq 200) { return $true }
        Start-Sleep -Seconds 3
    }
    if ($mal.Count) { Write-Info ('Siguen sin estar sanos: ' + ($mal -join ', ')) }
    return $false
}

# El SQL viaja por la entrada estandar: asi PowerShell 5.1 no estropea las comillas.
function Invoke-Sql([string]$base, [string]$sql) {
    $salida = $sql | docker compose -p $Proyecto exec -T $base sh -c 'psql -X -q -At -v ON_ERROR_STOP=1 -U $POSTGRES_USER -d $POSTGRES_DB'
    if ($LASTEXITCODE -ne 0) { throw "La consulta en $base fallo" }
    return @($salida | Where-Object { "$_".Trim() -ne '' })
}
function Get-Valor([string]$base, [string]$sql) {
    $filas = @(Invoke-Sql $base $sql)
    if ($filas.Count) { return "$($filas[0])".Trim() }
    return ''
}
function Invoke-Redis([string]$s, [string]$comando) {
    return @(docker compose -p $Proyecto exec -T $s sh -c ('redis-cli -a $REDIS_PASSWORD --no-auth-warning ' + $comando) | Where-Object { "$_".Trim() -ne '' })
}

function Invoke-Api {
    param([string]$Ruta, [string]$Metodo = 'GET', $Cuerpo, [string]$Token, [string]$Base = $Api)
    $encabezados = @{}
    if ($Token) { $encabezados.Authorization = "Bearer $Token" }
    $p = @{ Uri = $Base + $Ruta; Method = $Metodo; Headers = $encabezados; UseBasicParsing = $true; TimeoutSec = 15 }
    if ($null -ne $Cuerpo) {
        $p.Body = [Text.Encoding]::UTF8.GetBytes(($Cuerpo | ConvertTo-Json -Depth 6 -Compress))
        $p.ContentType = 'application/json; charset=utf-8'
    }
    $texto = ''; $status = 0; $hdr = $null
    try {
        $r = Invoke-WebRequest @p
        $status = [int]$r.StatusCode; $texto = $r.Content; $hdr = $r.Headers
    } catch {
        $resp = $_.Exception.Response
        if ($null -ne $resp) {
            $status = [int]$resp.StatusCode; $hdr = $resp.Headers
            try { $texto = (New-Object IO.StreamReader($resp.GetResponseStream())).ReadToEnd() } catch { }
        }
    }
    $datos = $null
    if ($texto -and $texto -is [string]) { try { $datos = $texto | ConvertFrom-Json } catch { } }
    return [pscustomobject]@{ Status = $status; Datos = $datos; Headers = $hdr }
}
function Get-Header($resp, [string]$nombre) {
    if ($null -eq $resp.Headers) { return $null }
    foreach ($k in @($resp.Headers.Keys)) { if ($k -ieq $nombre) { return "$($resp.Headers[$k])" } }
    return $null
}
function Get-Status([string]$url) { return (Invoke-Api -Ruta '' -Base $url).Status }
function Test-Http([string]$nombre, $resp, [int[]]$esperados) {
    $det = if ($resp.Status -eq 0) { 'sin conexion' } else { "HTTP $($resp.Status)" }
    Add-Resultado $nombre ($esperados -contains $resp.Status) $det
}

function Get-TokenAdmin {
    if ($script:TokenAdmin) { return $script:TokenAdmin }
    if ($script:LoginAdminFallo) { return $null }
    $correo = if ($env:ADMIN_CORREO) { $env:ADMIN_CORREO } else { 'admin@lunaria.com' }
    $clave = $env:ADMIN_PASSWORD
    if (-not $clave) {
        if ($SinPausas) { $script:LoginAdminFallo = $true; return $null }
        Write-Info "El script necesita entrar como administrador para revisar pedidos y logs."
        $seguro = Read-Host "     Contrasena de $correo (no se guarda)" -AsSecureString
        $clave = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro))
    }
    $r = Invoke-Api '/api/auth/login' -Metodo POST -Cuerpo @{ correo = $correo; password = $clave }
    if ($r.Status -eq 200 -and $r.Datos.token) { $script:TokenAdmin = $r.Datos.token; return $script:TokenAdmin }
    Write-Info "No se pudo entrar como administrador (HTTP $($r.Status)). Las pruebas que lo necesitan quedaran OMITIDAS."
    $script:LoginAdminFallo = $true
    return $null
}

function Get-Foto {
    return [pscustomobject]@{
        Pedido = [int](Get-Valor sales-db 'select coalesce(max(id),0) from pedidos')
        Pago   = [int](Get-Valor sales-db 'select coalesce(max(id),0) from pagos')
        Stock  = [int](Get-Valor sales-db 'select coalesce(sum(stock),0) from inventario')
    }
}
function Get-EstadoPedido([int]$id) { return (Get-Valor sales-db "select estado from pedidos where id = $id") }

# ------------------------------------------------------------------ Etapa 1

function Invoke-Etapa1 {
    Write-Etapa 1 'Estado de los 15 contenedores' 'Todo debe estar encendido y sano antes de empezar.'
    foreach ($s in $Servicios) { $e = Get-Salud $s; Add-Resultado "Contenedor $s" ($e -eq 'healthy') $e }

    $r = Invoke-Api '/health/ready'
    $det = if ($r.Datos.services) { ($r.Datos.services.PSObject.Properties | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join ', ' } else { "HTTP $($r.Status)" }
    Add-Resultado 'Gateway listo: auth, catalog y sales responden' ($r.Status -eq 200) $det
    Add-Resultado "La tienda abre en $Tienda" ((Get-Status $Tienda) -eq 200)
    Add-Resultado "La consola abre en $Consola" ((Get-Status $Consola) -eq 200)

    foreach ($par in @(@('realtime', 3005), @('observability', 3004))) {
        docker compose -p $Proyecto exec -T $par[0] node -e "fetch('http://127.0.0.1:$($par[1])/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" | Out-Null
        Add-Resultado "Servicio $($par[0]) listo por dentro (puerto $($par[1]))" ($LASTEXITCODE -eq 0)
    }
    foreach ($b in 'auth-db', 'catalog-db', 'sales-db') {
        docker compose -p $Proyecto exec -T $b sh -c 'pg_isready -q -U $POSTGRES_USER' | Out-Null
        Add-Resultado "PostgreSQL $b acepta conexiones" ($LASTEXITCODE -eq 0)
    }
    foreach ($b in 'auth-redis', 'catalog-redis', 'event-bus') {
        Add-Resultado "Redis $b responde" (((Invoke-Redis $b 'ping') -join '') -match 'PONG')
    }
    $canales = Invoke-Redis 'event-bus' 'pubsub channels'
    Add-Resultado 'Realtime esta suscrito al bus de eventos' ($canales.Count -gt 0) ($canales -join ', ')

    Write-Info ('Hoy hay: {0} usuarios, {1} productos, {2} pedidos y {3} pagos.' -f `
        (Get-Valor auth-db 'select count(*) from usuarios'), (Get-Valor catalog-db 'select count(*) from productos'),
        (Get-Valor sales-db 'select count(*) from pedidos'), (Get-Valor sales-db 'select count(*) from pagos'))
}

# ------------------------------------------------------------------ Etapa 2

function Show-Usuarios {
    Invoke-Sql auth-db @'
select '#' || u.id || '  ' || u.correo || '  rol=' || r.nombre || '  activo=' || u.activo
from usuarios u join roles r on r.id = u.rol_id order by u.id
'@ | ForEach-Object { Write-Info $_ }
}

function Invoke-Etapa2 {
    Write-Etapa 2 'Usuarios: auth, auth-db y auth-redis' 'Registro, inicio de sesion, contrasenas cifradas y bloqueo por intentos.'
    Write-Info 'Usuarios que hay ahora:'
    Show-Usuarios
    $sqlClientes = "select count(*) from usuarios u join roles r on r.id = u.rol_id where r.nombre = 'cliente'"
    $antes = [int](Get-Valor auth-db $sqlClientes)

    Start-Paso 'Crear tus clientes' 'El registro guarda el usuario en auth-db con rol cliente y la contrasena cifrada.'
    Write-Accion 'Abre DOS ventanas del navegador: A = normal (cliente) y B = incognito (admin).'
    Write-Paso "Ventana A: entra a $Tienda, pulsa Iniciar sesion > Crear cuenta y registra tus clientes."
    Write-Paso 'La contrasena necesita 8 caracteres o mas, con letras y numeros.'
    if (Wait-Usuario 'Cuando hayas creado los clientes') {
        $despues = [int](Get-Valor auth-db $sqlClientes)
        Add-Resultado 'Se crearon clientes nuevos en auth-db' ($despues -gt $antes) "antes $antes, ahora $despues"
        Show-Usuarios
        $planas = Get-Valor auth-db @'
select count(*) from usuarios where password_hash is not null and password_hash not like '$2%'
'@
        Add-Resultado 'Todas las contrasenas estan cifradas con bcrypt (nunca en texto plano)' ($planas -eq '0')
    } else { Add-Resultado 'Registro de clientes' $null }

    $admins = [int](Get-Valor auth-db "select count(*) from usuarios u join roles r on r.id = u.rol_id where r.nombre = 'administrador' and u.activo")
    Add-Resultado 'Existe un administrador activo' ($admins -ge 1) "$admins"

    Start-Paso 'Entrar como administrador' 'Auth entrega un token (JWT) y el panel solo se abre con rol administrador.'
    Write-Accion "Ventana B (incognito): entra a $Tienda/admin con el administrador."
    if (Wait-Usuario 'Cuando veas el panel de administracion') {
        Add-Resultado 'Inicio de sesion del admin en el navegador' (Confirm-Usuario 'Entraste y ves el menu (Resumen, Por preparar, Repartos...)?')
    }
    $t = Get-TokenAdmin
    if ($t) {
        $me = Invoke-Api '/api/auth/me' -Token $t
        Add-Resultado 'Auth valida el token y confirma el rol administrador' ($me.Status -eq 200 -and "$($me.Datos.rol) $($me.Datos.usuario.rol)" -match 'administrador') "HTTP $($me.Status)"
    } else { Add-Resultado 'Sesion de administrador para las comprobaciones' $null }

    Start-Paso 'Bloqueo por intentos fallidos' 'auth-redis cuenta los intentos y bloquea la cuenta 1 minuto.'
    Write-Accion 'Ventana A: cierra sesion e intenta entrar con un CLIENTE y una contrasena MAL escrita, 9 veces seguidas.'
    Write-Info 'Usa un cliente y no el admin: esa cuenta queda bloqueada 1 minuto.'
    if (Wait-Usuario 'Cuando veas el aviso de demasiados intentos') {
        $claves = Invoke-Redis auth-redis '--scan --pattern auth:login:*'
        Add-Resultado 'auth-redis lleva la cuenta de intentos fallidos' ($claves.Count -gt 0) "$($claves.Count) contadores"
        Add-Resultado 'La cuenta se bloquea tras demasiados intentos' (Confirm-Usuario 'Aparecio el mensaje de demasiados intentos?')
        Write-Info 'Espera 1 minuto y entra con la contrasena correcta: el contador expira solo.'
    }
}

# ------------------------------------------------------------------ Etapa 3

function Invoke-Etapa3 {
    Write-Etapa 3 'Catalogo: catalog, catalog-db y catalog-redis' 'Productos, fotos, cache y que Catalog y Sales tengan las mismas variantes.'
    $r = Invoke-Api '/api/productos'
    $productos = @($r.Datos)
    Add-Resultado 'La API devuelve los productos' ($r.Status -eq 200 -and $productos.Count -gt 0) "$($productos.Count) productos"
    Add-Resultado 'Catalog obtiene el stock desde Sales' ((Get-Header $r 'X-Stock-Disponible') -eq 'true')
    $cat = Invoke-Api '/api/categorias'
    Add-Resultado 'La API devuelve las categorias' ($cat.Status -eq 200 -and @($cat.Datos).Count -gt 0) "$(@($cat.Datos).Count) categorias"

    $conFoto = @($productos | Where-Object { $_.imagen_url })
    $rotas = @($conFoto | Where-Object {
            $url = if ($_.imagen_url -match '^https?://') { $_.imagen_url } else { $Tienda + $_.imagen_url }
            (Get-Status $url) -ne 200 })
    Add-Resultado 'Las fotos de los productos cargan' ($conFoto.Count -gt 0 -and $rotas.Count -eq 0) "$($conFoto.Count - $rotas.Count) de $($productos.Count) con foto"
    $rotas | Select-Object -First 5 | ForEach-Object { Write-Info "Sin foto: #$($_.id) $($_.nombre) -> $($_.imagen_url)" }

    $claves = Invoke-Redis catalog-redis '--scan --pattern catalog:*'
    Add-Resultado 'catalog-redis guarda la cache de productos' ($claves.Count -gt 0) ($claves -join ', ')

    # Cada base es de un servicio: las variantes viven en catalog-db y su stock en sales-db.
    $enCatalog = @(Invoke-Sql catalog-db 'select id from variantes_producto where activo and not inventario_pendiente order by id')
    $enSales = @(Invoke-Sql sales-db 'select variante_id from inventario order by variante_id')
    $diferencias = @(Compare-Object -ReferenceObject $enCatalog -DifferenceObject $enSales)
    Add-Resultado 'Catalog y Sales tienen las mismas variantes (bases separadas consistentes)' ($diferencias.Count -eq 0) "catalog-db $($enCatalog.Count), sales-db $($enSales.Count)"
    $agotadas = Get-Valor sales-db 'select count(*) from inventario where stock = 0'
    Write-Info "Variantes agotadas ahora: $agotadas"

    Start-Paso 'Recorrer el catalogo' 'Lo que comprobo el script, ahora visto en el navegador.'
    Write-Accion 'Ventana A: recorre la tienda. Filtra Mujer / Hombre / Ninos, abre un producto y elige talla y color.'
    if (Wait-Usuario 'Cuando hayas recorrido el catalogo') {
        Add-Resultado 'Catalogo en el navegador' (Confirm-Usuario 'Se ven las fotos, los precios y el stock de cada talla?')
    }
}

# ------------------------------------------------------------------ Etapa 4

function Invoke-Etapa4 {
    Write-Etapa 4 'Compra casi real: sales y sales-db' 'Un pago rechazado y uno aprobado, con descuento de stock.'
    Write-Info 'Tarjetas de prueba (vencimiento 12/30, CVV 123; Amex usa CVV 1234):'
    Write-Info '  4000 0000 0000 9995  RECHAZADA: fondos insuficientes'
    Write-Info '  4000 0000 0000 0002  RECHAZADA: el banco la rechaza'
    Write-Info '  4242 4242 4242 4242  APROBADA (Visa)'
    Write-Info '  5555 5555 5555 4444  APROBADA (Mastercard)'
    $f = Get-Foto

    Start-Paso 'Pago rechazado' 'Si el banco rechaza, no se crea pedido ni se toca el stock.'
    Write-Accion 'Ventana A (cliente): agrega 2 o 3 prendas a la bolsa y ve a pagar.'
    Write-Paso 'En Entrega pon el nombre de quien recibe, marca el lugar en el mapa y elige entrega para HOY.'
    Write-Paso 'Paga con la tarjeta 4000 0000 0000 9995: debe salir RECHAZADA.'
    if (Wait-Usuario 'Cuando veas el pago rechazado') {
        $fila = Get-Valor sales-db "select estado, coalesce(motivo,''), monto from pagos where id > $($f.Pago) order by id desc limit 1"
        $c = $fila -split '\|'
        $det = if ($fila) { "monto $($c[2]): $($c[1])" } else { 'no hay pago nuevo' }
        Add-Resultado 'Sales registro el pago rechazado' ($c[0] -eq 'rechazado') $det
        $f2 = Get-Foto
        Add-Resultado 'El pago rechazado NO creo pedido' ($f2.Pedido -eq $f.Pedido)
        Add-Resultado 'El pago rechazado NO desconto stock' ($f2.Stock -eq $f.Stock) "stock total $($f2.Stock)"
        $f = $f2
    }

    Start-Paso 'Pago aprobado' 'Pedido, pago y descuento de stock en una sola transaccion; el admin lo ve en vivo.'
    Write-Info 'Antes de pagar de nuevo, deja la ventana B (admin) en Resumen para ver si la compra llega sola.'
    Write-Accion 'En la ventana A pulsa "Probar con otra tarjeta" y paga con 4242 4242 4242 4242.'
    if (-not (Wait-Usuario 'Cuando veas "Recibimos tu compra"')) { Add-Resultado 'Compra aprobada' $null; return }

    $p = Get-Valor sales-db "select id, estado, total, nombre_cliente from pedidos where id > $($f.Pedido) order by id desc limit 1"
    if (-not $p) { Add-Resultado 'Sales creo el pedido' $false 'no hay pedido nuevo'; return }
    $c = $p -split '\|'
    $script:PedidoId = [int]$c[0]
    $id = $script:PedidoId
    Add-Resultado "Sales creo el pedido #$id" ($c[1] -eq 'pendiente') "estado $($c[1]), total $($c[2]), recibe $($c[3])"

    $pc = (Get-Valor sales-db "select estado, monto, coalesce(marca,''), coalesce(ultimos4,'') from pagos where pedido_id = $id order by id desc limit 1") -split '\|'
    Add-Resultado 'El pago quedo aprobado y unido al pedido' ($pc[0] -eq 'aprobado') "$($pc[2]) terminada en $($pc[3])"
    Add-Resultado 'Lo cobrado es igual al total del pedido (lo calcula el servidor)' ($pc.Count -gt 1 -and [decimal]$pc[1] -eq [decimal]$c[2]) "cobrado $($pc[1])"
    Add-Resultado 'Solo se guardaron los ultimos 4 digitos de la tarjeta' ("$($pc[3])".Length -eq 4)

    Write-Info 'Lo que compraste:'
    Invoke-Sql sales-db "select '  ' || cantidad || ' x ' || nombre_producto || ' (' || talla || ', ' || color || ') a ' || precio_unitario from detalle_pedido where pedido_id = $id" |
        ForEach-Object { Write-Info $_ }
    $vendidas = [int](Get-Valor sales-db "select coalesce(sum(cantidad),0) from detalle_pedido where pedido_id = $id")
    $f2 = Get-Foto
    Add-Resultado 'El stock bajo exactamente lo comprado' (($f.Stock - $f2.Stock) -eq $vendidas) "vendidas $vendidas, stock $($f.Stock) -> $($f2.Stock)"
    $mov = [int](Get-Valor sales-db "select count(*) from movimientos_inventario where pedido_id = $id")
    Add-Resultado 'Quedo el movimiento de inventario (auditoria del stock)' ($mov -gt 0) "$mov movimientos"
    $avisos = [int](Get-Valor sales-db "select count(*) from notificaciones where pedido_id = $id")
    Add-Resultado 'Se generaron los avisos del pedido' ($avisos -gt 0) "$avisos avisos"
    $t = Get-TokenAdmin
    if ($t) { Test-Http 'El admin consulta el pedido por la API' (Invoke-Api "/api/pedidos/$id" -Token $t) 200 }
    Add-Resultado 'Tiempo real: la compra aparecio sola en el panel del admin' (Confirm-Usuario 'En la ventana B aparecio la compra sin recargar la pagina?')
}

# ------------------------------------------------------------------ Etapa 5

function Invoke-Etapa5 {
    Write-Etapa 5 'Despacho y entrega en vivo: sales, event-bus y realtime' 'El admin prepara y envia; el cliente lo ve cambiar solo.'
    if ($SinPausas) { Add-Resultado 'Despacho y entrega (se hace en el navegador)' $null; return }
    if (-not $script:PedidoId) {
        $ultimo = Get-Valor sales-db "select id from pedidos where estado in ('pendiente','preparando','enviado') order by id desc limit 1"
        if ($ultimo) { $script:PedidoId = [int]$ultimo }
    }
    $id = $script:PedidoId
    if (-not $id) { Add-Resultado 'Hay un pedido para despachar' $false 'haz primero la etapa 4'; return }
    Write-Info "Pedido que vamos a seguir: #$id (estado $(Get-EstadoPedido $id))"

    Start-Paso 'Preparar el pedido' 'Sales cambia el estado, publica el evento en event-bus y Realtime lo envia al cliente.'
    Write-Accion "Ventana A: abre Mis pedidos > pedido #$id (seguimiento) y dejala a la vista."
    Write-Accion 'Ventana B: menu Por preparar > marca el pedido como preparado.'
    if (Wait-Usuario 'Cuando lo hayas marcado') {
        $e = Get-EstadoPedido $id
        Add-Resultado 'El pedido paso a preparando' ($e -eq 'preparando') "estado $e"
        $h = [int](Get-Valor sales-db "select count(*) from historial_estado_pedido where pedido_id = $id and estado_nuevo = 'preparando'")
        Add-Resultado 'El cambio quedo en el historial del pedido' ($h -gt 0)
        Add-Resultado 'Tiempo real: el seguimiento del cliente cambio solo' (Confirm-Usuario 'En la ventana A cambio el estado y salio el aviso, sin recargar?')
    }

    Start-Paso 'Enviar con un repartidor' 'Se crea el viaje y el cliente ve el recorrido en el mapa.'
    Write-Accion 'Ventana B: menu Repartos > elige el pedido y un repartidor > envialo.'
    if (Wait-Usuario 'Cuando hayas enviado el reparto') {
        $e = Get-EstadoPedido $id
        Add-Resultado 'El pedido paso a enviado' ($e -eq 'enviado') "estado $e"
        $ent = Get-Valor sales-db "select coalesce(repartidor,''), coalesce(vehiculo,''), coalesce(placa,''), coalesce(viaje_id::text,'') from entregas where pedido_id = $id"
        $c = $ent -split '\|'
        Add-Resultado 'Se asigno repartidor y viaje' ([bool]$ent -and [bool]$c[3]) "$($c[0]), $($c[1]) $($c[2])"
        Add-Resultado 'El cliente ve al repartidor en el mapa' (Confirm-Usuario 'En la ventana A dice "Va en camino" y el repartidor se mueve en el mapa?')
    }

    Start-Paso 'Mensajes entre la tienda y el cliente' 'Una conversacion por cliente, abierta las 24 horas desde el icono de mensajes. Los escriben ustedes y llegan en vivo.'
    Write-Accion 'Ventana A (cliente): pulsa el boton flotante Mensajes (abajo a la derecha) y ESCRIBE a la tienda.'
    Write-Accion 'Ventana B (admin): pulsa el boton flotante Mensajes, toca el chat del cliente y RESPONDE.'
    if (Wait-Usuario 'Cuando se hayan escrito') {
        $cli = Get-Valor sales-db "select usuario_id from pedidos where id = $id"
        $m = [int](Get-Valor sales-db "select count(*) from mensajes where usuario_id = $cli")
        Add-Resultado 'Los mensajes quedaron guardados en sales-db' ($m -ge 2) "$m mensajes"
        Write-Info 'Lo que quedo guardado (debe ser lo que escribieron):'
        Invoke-Sql sales-db "select '  ' || to_char(creado_en,'HH24:MI') || '  ' || autor || ': ' || texto from mensajes where usuario_id = $cli order by id" |
            ForEach-Object { Write-Info $_ }
        $tiendaEscribio = [int](Get-Valor sales-db "select count(*) from mensajes where usuario_id = $cli and autor = 'tienda'")
        $clienteEscribio = [int](Get-Valor sales-db "select count(*) from mensajes where usuario_id = $cli and autor = 'cliente'")
        Add-Resultado 'Escribieron los dos: la tienda y el cliente' ($tiendaEscribio -gt 0 -and $clienteEscribio -gt 0) "tienda $tiendaEscribio, cliente $clienteEscribio"
        Add-Resultado 'Chat en vivo' (Confirm-Usuario 'Cada mensaje llego a la otra ventana sin recargar?')
    }

    Start-Paso 'Recibir el pedido' 'El pedido termina en entregado y queda todo su historial.'
    Write-Accion 'Ventana A: espera a que llegue el repartidor ("Llego tu pedido") y pulsa Ya lo recibi.'
    if (Wait-Usuario 'Cuando lo hayas confirmado') {
        $e = Get-EstadoPedido $id
        Add-Resultado 'El pedido quedo entregado' ($e -eq 'entregado') "estado $e"
        Write-Info 'Historial del pedido:'
        Invoke-Sql sales-db "select '  ' || to_char(fecha_cambio,'HH24:MI:SS') || '  ' || coalesce(estado_anterior,'-') || ' -> ' || estado_nuevo || '  ' || coalesce(observacion,'') from historial_estado_pedido where pedido_id = $id order by id" |
            ForEach-Object { Write-Info $_ }
    }
}

# ------------------------------------------------------------------ Etapa 6

function Invoke-Etapa6 {
    Write-Etapa 6 'Cancelacion y reembolso' 'Al cancelar, el pago se reembolsa y el stock vuelve una sola vez.'
    $f = Get-Foto
    Start-Paso 'Comprar y cancelar' 'Cancelar devuelve el dinero (reembolso simulado) y el stock, una sola vez.'
    Write-Accion 'Ventana A: compra otra prenda con la tarjeta 5555 5555 5555 4444.'
    Write-Accion 'Luego, en el seguimiento de ESE pedido, pulsa Cancelar pedido (antes de que el admin lo envie).'
    if (-not (Wait-Usuario 'Cuando lo hayas cancelado')) { Add-Resultado 'Cancelacion' $null; return }

    $p = Get-Valor sales-db "select id, estado from pedidos where id > $($f.Pedido) order by id desc limit 1"
    if (-not $p) { Add-Resultado 'Hay un pedido nuevo para cancelar' $false; return }
    $c = $p -split '\|'
    $id = [int]$c[0]
    Add-Resultado "El pedido #$id quedo cancelado" ($c[1] -eq 'cancelado') "estado $($c[1])"
    $pago = Get-Valor sales-db "select estado from pagos where pedido_id = $id order by id desc limit 1"
    Add-Resultado 'El pago se reembolso' ($pago -eq 'reembolsado') "pago $pago"
    $neto = [int](Get-Valor sales-db "select coalesce(sum(cantidad_delta),0) from movimientos_inventario where pedido_id = $id")
    Add-Resultado 'El stock volvio exactamente (venta + devolucion = 0)' ($neto -eq 0) "neto $neto"
    $f2 = Get-Foto
    Add-Resultado 'El stock total quedo igual que antes de la compra' ($f2.Stock -eq $f.Stock) "$($f.Stock) -> $($f2.Stock)"
}

# ------------------------------------------------------------------ Etapa 7

function Invoke-Etapa7 {
    Write-Etapa 7 'Logs: observability, logs-db y admin-console' 'Cada servicio escribe sus logs; Observability los guarda en MongoDB.'
    $t = Get-TokenAdmin
    if (-not $t) { Add-Resultado 'Consulta de logs' $null 'sin sesion de admin' }
    else {
        $r = Invoke-Api '/api/logs/resumen' -Token $t -Base $Consola
        $det = if ($r.Status -eq 200) { "solicitudes registradas: $($r.Datos.totales.solicitudes)" } else { "HTTP $($r.Status)" }
        Add-Resultado 'La consola responde el resumen de logs' ($r.Status -eq 200) $det
        $l = Invoke-Api '/api/logs?evento=payment_approved&limite=5' -Token $t -Base $Consola
        $regs = @($l.Datos.registros)
        if ($regs.Count -eq 0) { Add-Resultado 'Hay compras aprobadas en los logs' $false 'haz una compra (etapa 4)' }
        else {
            Add-Resultado 'Hay compras aprobadas en los logs' $true "$($regs.Count) recientes"
            $rid = $regs[0].requestId
            $todos = @((Invoke-Api "/api/logs?requestId=$rid&limite=100" -Token $t -Base $Consola).Datos.registros)
            $srv = @($todos | ForEach-Object { $_.service } | Sort-Object -Unique)
            $faltan = @('api-gateway', 'sales', 'catalog' | Where-Object { $srv -notcontains $_ })
            Add-Resultado 'Un mismo request ID une Gateway, Sales y Catalog' ($faltan.Count -eq 0) ($srv -join ', ')
            Write-Info "Request ID de esa compra: $rid"
        }
    }
    Start-Paso 'Ver los logs en la consola' 'La consola de administracion lee los logs guardados en MongoDB.'
    Write-Accion "Abre $Consola, entra con el admin y busca payment_approved; abre uno y mira su request ID."
    if (Wait-Usuario 'Cuando lo hayas revisado') {
        Add-Resultado 'Consola de logs en el navegador' (Confirm-Usuario 'Viste los logs de tu compra y los graficos del resumen?')
    }
}

# ------------------------------------------------------------------ Caidas

# Detiene un contenedor, comprueba como se comporta la tienda, te deja probarlo y lo vuelve a encender.
function Test-Caida {
    param([string]$Servicio, [string]$Titulo, [scriptblock]$Antes, [scriptblock]$Comprobar,
        [string[]]$Probar, [string]$Esperado, [scriptblock]$Despues)
    Write-Host ''
    Write-Host "  --- Se cae $Titulo ($Servicio) ---" -ForegroundColor Magenta
    if (-not $SinPausas) {
        $r = Read-Host "     Voy a APAGAR '$Servicio'. Enter para seguir (o s y Enter para saltar)"
        if ("$r".Trim().ToLower() -eq 's') { Add-Resultado "Caida de $Servicio" $null; return }
    }
    if ($Antes) { & $Antes }
    Stop-Servicio $Servicio
    try {
        Start-Sleep -Seconds 3
        & $Comprobar
        if (-not $SinPausas -and $Probar) {
            foreach ($t in $Probar) { Write-Accion $t }
            Write-Info "Esperado: $Esperado"
            Add-Resultado "Con $Servicio apagado, el navegador se comporta como se espera" (Confirm-Usuario 'Paso asi?')
        }
    } finally {
        Write-Info "Encendiendo '$Servicio' de nuevo y esperando a que todo este sano..."
        Start-Servicio $Servicio
    }
    Add-Resultado "Al encender $Servicio, todo vuelve a estar sano" (Wait-Listo)
    if ($Despues) { & $Despues }
}

function Wait-Hasta([scriptblock]$condicion, [int]$segundos = 60) {
    $fin = (Get-Date).AddSeconds($segundos)
    while ((Get-Date) -lt $fin) {
        if (& $condicion) { return $true }
        Start-Sleep -Seconds 2
    }
    return $false
}

function Invoke-Etapa8 {
    Write-Etapa 8 'Caidas de servicios' 'Se apaga un servicio a la vez: lo demas debe seguir funcionando y recuperarse solo.'
    if (-not (Wait-Listo 30)) { Add-Resultado 'Todo sano antes de empezar las caidas' $false; return }
    $t = Get-TokenAdmin

    Test-Caida -Servicio 'sales' -Titulo 'el servicio de ventas' -Comprobar {
        Test-Http 'El Gateway avisa que no esta listo' (Invoke-Api '/health/ready') 503
        $r = Invoke-Api '/api/productos'
        Test-Http 'El catalogo SIGUE disponible' $r 200
        Add-Resultado 'Catalog avisa que el stock no esta disponible' ((Get-Header $r 'X-Stock-Disponible') -eq 'false')
        if ($t) { Test-Http 'Pedidos falla de forma controlada (sin colgarse)' (Invoke-Api '/api/pedidos' -Token $t) 502, 503, 504 }
    } -Probar 'Recarga la tienda (ventana A) y abre Mis pedidos o intenta pagar.' `
        -Esperado 'Los productos se ven pero sin stock; pedidos y pago muestran un error claro y no cobran.'

    Test-Caida -Servicio 'catalog' -Titulo 'el servicio de catalogo' -Comprobar {
        Test-Http 'El Gateway avisa que no esta listo' (Invoke-Api '/health/ready') 503
        Test-Http 'Los productos no cargan (error controlado)' (Invoke-Api '/api/productos') 502, 503, 504
        if ($t) { Test-Http 'Los pedidos SIGUEN disponibles (estan en Sales)' (Invoke-Api '/api/pedidos' -Token $t) 200 }
    } -Probar 'Recarga la tienda y luego abre Mis pedidos.' `
        -Esperado 'La coleccion dice que no se pudo cargar; Mis pedidos si funciona.'

    Test-Caida -Servicio 'auth' -Titulo 'el servicio de usuarios' -Comprobar {
        Test-Http 'El Gateway avisa que no esta listo' (Invoke-Api '/health/ready') 503
        Test-Http 'El catalogo SIGUE disponible (es publico)' (Invoke-Api '/api/productos') 200
        Test-Http 'El login falla de forma controlada' (Invoke-Api '/api/auth/login' -Metodo POST -Cuerpo @{ correo = 'nadie@lunaria.test'; password = 'x' }) 502, 503, 504
        if ($t) { Test-Http 'Las rutas privadas se niegan (no se puede verificar la sesion)' (Invoke-Api '/api/pedidos' -Token $t) 503 }
    } -Probar 'Navega el catalogo e intenta iniciar sesion.' `
        -Esperado 'El catalogo se ve; el inicio de sesion muestra un error.'

    Test-Caida -Servicio 'realtime' -Titulo 'el tiempo real (WebSockets)' -Comprobar {
        Test-Http 'El Gateway sigue listo (realtime no es obligatorio)' (Invoke-Api '/health/ready') 200
        Test-Http 'El catalogo sigue disponible' (Invoke-Api '/api/productos') 200
        Test-Http 'Los WebSockets no responden' (Invoke-Api '/socket.io/?EIO=4&transport=polling') 502, 503, 504
    } -Probar 'Ventana B: cambia el estado de algun pedido o el stock de un producto. Mira la ventana A sin recargar.' `
        -Esperado 'En la ventana A NO cambia solo; al recargar si aparece el cambio (se guardo en la base).' `
        -Despues {
        Add-Resultado 'Los WebSockets vuelven a responder' (Wait-Hasta { (Invoke-Api '/socket.io/?EIO=4&transport=polling').Status -eq 200 } 30)
    }

    Test-Caida -Servicio 'observability' -Titulo 'el servicio de logs' -Comprobar {
        Test-Http 'La tienda sigue lista' (Invoke-Api '/health/ready') 200
        Test-Http 'El catalogo sigue disponible' (Invoke-Api '/api/productos') 200
        if ($t) { Test-Http 'La consola no puede leer logs (error controlado)' (Invoke-Api '/api/logs' -Token $t -Base $Consola) 502, 503, 504 }
    } -Probar "Usa la tienda normalmente y abre los logs en $Consola." `
        -Esperado 'La tienda funciona igual; la consola dice que los logs no estan disponibles.' `
        -Despues {
        if ($t) { Add-Resultado 'La consola vuelve a leer logs' (Wait-Hasta { (Invoke-Api '/api/logs?limite=1' -Token $t -Base $Consola).Status -eq 200 } 60) }
    }

    Test-Caida -Servicio 'api-gateway' -Titulo 'el API Gateway' -Comprobar {
        Test-Http 'La pagina de la tienda se sigue sirviendo (frontend aparte)' (Invoke-Api '' -Base $Tienda) 200
        Test-Http 'La API no responde' (Invoke-Api '/api/productos') 0, 502, 503, 504
        if ($t) { Test-Http 'La consola de logs SIGUE funcionando (no pasa por el Gateway)' (Invoke-Api '/api/logs?limite=1' -Token $t -Base $Consola) 200 }
    } -Probar "Recarga la tienda y abre $Consola." `
        -Esperado 'La tienda abre pero no carga la coleccion; la consola de logs funciona.'

    Test-Caida -Servicio 'frontend' -Titulo 'la pagina de la tienda' -Comprobar {
        Test-Http 'La tienda no abre' (Invoke-Api '' -Base $Tienda) 0, 502, 503, 504
        Test-Http 'La API sigue lista' (Invoke-Api '/health/ready') 200
        Test-Http 'La consola sigue abriendo' (Invoke-Api '' -Base $Consola) 200
    } -Probar "Recarga la tienda y abre $Consola." `
        -Esperado 'La tienda no abre; la consola si.'
}

function Invoke-Etapa9 {
    Write-Etapa 9 'Caidas de bases de datos y Redis' 'Cada base es de un solo servicio: si una cae, solo se afecta lo suyo.'
    if (-not (Wait-Listo 30)) { Add-Resultado 'Todo sano antes de empezar las caidas' $false; return }
    $t = Get-TokenAdmin

    Test-Caida -Servicio 'sales-db' -Titulo 'la base de ventas' -Comprobar {
        Test-Http 'El Gateway avisa que no esta listo' (Invoke-Api '/health/ready') 503
        $r = Invoke-Api '/api/productos'
        Test-Http 'El catalogo SIGUE disponible (su base es otra)' $r 200
        Add-Resultado 'Catalog avisa que el stock no esta disponible' ((Get-Header $r 'X-Stock-Disponible') -eq 'false')
        if ($t) { Test-Http 'Los pedidos fallan de forma controlada' (Invoke-Api '/api/pedidos' -Token $t) 500, 502, 503, 504 }
    } -Probar 'Recarga la tienda e intenta ver Mis pedidos o pagar.' `
        -Esperado 'Los productos se ven sin stock; pedidos y pagos dan error sin cobrar.' `
        -Despues {
        Add-Resultado 'El stock vuelve a mostrarse' (Wait-Hasta { (Get-Header (Invoke-Api '/api/productos') 'X-Stock-Disponible') -eq 'true' } 90)
    }

    $idSinCache = $null
    Test-Caida -Servicio 'catalog-db' -Titulo 'la base del catalogo' -Antes {
        # Se pide la lista para que este en cache; un detalle nunca pedido no estara.
        Invoke-Api '/api/productos' | Out-Null
        $script:IdSinCache = Get-Valor catalog-db 'select max(id) from productos'
        Invoke-Redis catalog-redis "del catalog:productos:detalle:$($script:IdSinCache)" | Out-Null
    } -Comprobar {
        Test-Http 'El Gateway avisa que no esta listo' (Invoke-Api '/health/ready') 503
        Test-Http 'La lista de productos se sigue viendo desde la cache Redis' (Invoke-Api '/api/productos') 200
        Test-Http 'Lo que no esta en cache falla de forma controlada' (Invoke-Api "/api/productos/$($script:IdSinCache)") 500, 502, 503, 504
        if ($t) { Test-Http 'Los pedidos SIGUEN disponibles (estan en sales-db)' (Invoke-Api '/api/pedidos' -Token $t) 200 }
    } -Probar 'Recarga la tienda enseguida y abre Mis pedidos; luego espera 1 minuto y recarga otra vez.' `
        -Esperado 'Al principio la coleccion se ve (cache); pasado 1 minuto falla. Mis pedidos funciona siempre.'

    Test-Caida -Servicio 'auth-db' -Titulo 'la base de usuarios' -Comprobar {
        Test-Http 'El Gateway avisa que no esta listo' (Invoke-Api '/health/ready') 503
        Test-Http 'El catalogo SIGUE disponible' (Invoke-Api '/api/productos') 200
        Test-Http 'El login falla de forma controlada' (Invoke-Api '/api/auth/login' -Metodo POST -Cuerpo @{ correo = 'nadie@lunaria.test'; password = 'x' }) 500, 502, 503, 504
        if ($t) { Test-Http 'Las rutas privadas se niegan (no se puede verificar la sesion)' (Invoke-Api '/api/pedidos' -Token $t) 503 }
    } -Probar 'Navega el catalogo e intenta iniciar sesion.' `
        -Esperado 'El catalogo se ve; el inicio de sesion muestra un error.'

    $script:RidDuranteCaida = $null
    Test-Caida -Servicio 'logs-db' -Titulo 'la base de logs (MongoDB)' -Comprobar {
        Test-Http 'La tienda sigue lista' (Invoke-Api '/health/ready') 200
        $r = Invoke-Api '/api/productos/987654321'
        $script:RidDuranteCaida = Get-Header $r 'X-Request-ID'
        Test-Http 'La tienda sigue atendiendo (y escribiendo logs en archivo)' $r 404
        if ($t) { Test-Http 'La consola no puede leer logs (error controlado)' (Invoke-Api '/api/logs?limite=1' -Token $t -Base $Consola) 500, 502, 503, 504 }
    } -Probar "Usa la tienda y abre los logs en $Consola." `
        -Esperado 'La tienda funciona igual; la consola dice que los logs no estan disponibles.' `
        -Despues {
        if ($t -and $script:RidDuranteCaida) {
            $rid = $script:RidDuranteCaida
            Add-Resultado 'Los logs escritos durante la caida NO se pierden: aparecen al volver' `
            (Wait-Hasta { @((Invoke-Api "/api/logs?requestId=$rid&limite=5" -Token $t -Base $Consola).Datos.registros).Count -gt 0 } 90) "request $rid"
        }
    }

    Test-Caida -Servicio 'catalog-redis' -Titulo 'la cache del catalogo' -Comprobar {
        Test-Http 'El Gateway informa que a Catalog le falta su Redis' (Invoke-Api '/health/ready') 503
        Test-Http 'Pero los productos se siguen leyendo, directo de catalog-db' (Invoke-Api '/api/productos') 200
    } -Probar 'Recarga la tienda.' -Esperado 'Todo se ve igual, solo un poco mas lento.' -Despues {
        Add-Resultado 'La cache se vuelve a llenar' (Wait-Hasta { Invoke-Api '/api/productos' | Out-Null; (Invoke-Redis catalog-redis '--scan --pattern catalog:*').Count -gt 0 } 30)
    }

    Test-Caida -Servicio 'auth-redis' -Titulo 'el contador de intentos de login' -Comprobar {
        Test-Http 'El Gateway informa que a Auth le falta su Redis' (Invoke-Api '/health/ready') 503
        Test-Http 'Pero el login sigue respondiendo (cuenta los intentos en memoria)' (Invoke-Api '/api/auth/login' -Metodo POST -Cuerpo @{ correo = 'nadie@lunaria.test'; password = 'ClaveMala123' }) 401
    } -Probar 'Cierra sesion en la ventana A y vuelve a entrar con tu cliente.' -Esperado 'Entras normalmente.'

    Test-Caida -Servicio 'event-bus' -Titulo 'el bus de eventos' -Comprobar {
        Test-Http 'La tienda sigue lista' (Invoke-Api '/health/ready') 200
        Test-Http 'El catalogo sigue disponible' (Invoke-Api '/api/productos') 200
        if ($t) { Test-Http 'Los pedidos siguen disponibles' (Invoke-Api '/api/pedidos' -Token $t) 200 }
    } -Probar 'Ventana B: cambia el estado de algun pedido o el stock de un producto. Mira la ventana A sin recargar.' `
        -Esperado 'El cambio se guarda pero NO llega en vivo; al recargar la ventana A si aparece.' `
        -Despues {
        Add-Resultado 'Realtime se vuelve a suscribir al bus' (Wait-Hasta { (Invoke-Redis 'event-bus' 'pubsub channels').Count -gt 0 } 60)
    }
}

# ------------------------------------------------------------------ Programa

New-Item -ItemType Directory -Force -Path 'logs' | Out-Null
$archivo = Join-Path 'logs' ('prueba-funcional-{0:yyyyMMdd-HHmm}.txt' -f (Get-Date))
Start-Transcript -Path $archivo | Out-Null
try {
    Write-Host ''
    Write-Host 'PRUEBA FUNCIONAL DE LA TIENDA' -ForegroundColor White
    Write-Host "Proyecto Docker: $Proyecto | Tienda: $Tienda | API: $Api | Consola: $Consola" -ForegroundColor Gray
    Write-Host "Etapas $Desde a $Hasta$(if ($SinPausas) { ' (solo comprobaciones automaticas)' })" -ForegroundColor Gray
    if ($Hasta -ge 8) { Write-Host 'Las etapas 8 y 9 apagan contenedores un momento y los vuelven a encender.' -ForegroundColor DarkYellow }
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'No se encontro docker. Abre Docker Desktop.' }
    if (-not (Get-Contenedor 'api-gateway')) { throw "No hay contenedores del proyecto '$Proyecto'. Levantalo con: docker compose up -d --wait" }

    for ($n = $Desde; $n -le $Hasta; $n++) {
        try { & "Invoke-Etapa$n" }
        catch { Add-Resultado 'Error inesperado en la etapa' $false "$($_.Exception.Message)" }
    }
} finally {
    $ok = @($script:Resultados | Where-Object { $_.Estado -eq 'OK' }).Count
    $fallos = @($script:Resultados | Where-Object { $_.Estado -eq 'FALLO' })
    $omitidas = @($script:Resultados | Where-Object { $_.Estado -eq 'OMITIDA' }).Count
    Write-Host ''
    Write-Host ('=' * 78) -ForegroundColor White
    $color = if ($fallos.Count) { 'Red' } else { 'Green' }
    Write-Host " RESULTADO: $ok correctas, $($fallos.Count) con fallo, $omitidas omitidas" -ForegroundColor $color
    foreach ($f in $fallos) { Write-Host "   FALLO [$($f.Etapa)] $($f.Prueba) $(if ($f.Detalle) { "($($f.Detalle))" })" -ForegroundColor Red }
    Write-Host " Detalle guardado en $archivo" -ForegroundColor Gray
    Write-Host ('=' * 78) -ForegroundColor White
    Stop-Transcript | Out-Null
    if ($fallos.Count) { $global:LASTEXITCODE = 1 } else { $global:LASTEXITCODE = 0 }
}
