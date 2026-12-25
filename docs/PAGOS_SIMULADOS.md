# Pagos simulados con tarjeta

El checkout (`/checkout` en la tienda) cobra con **tarjetas de prueba**. No hay pasarela real: ningún dato sale del sistema, y el servidor rechaza cualquier número que no esté en la lista de prueba. Nunca se guarda el número completo ni el CVV; del pago solo quedan la marca y los últimos 4 dígitos.

## Tarjetas de prueba

| Número | Marca | Resultado |
|---|---|---|
| 4242 4242 4242 4242 | Visa | Aprobado |
| 5555 5555 5555 4444 | Mastercard | Aprobado |
| 3782 822463 10005 | Amex (CVV de 4 dígitos) | Aprobado |
| 4000 0000 0000 0002 | Visa | Rechazado por el banco emisor |
| 4000 0000 0000 9995 | Visa | Fondos insuficientes |
| 5105 1051 0510 5100 | Mastercard | Tarjeta reportada como bloqueada |

Cualquier vencimiento futuro (MM/AA) y cualquier CVV con el largo de la marca. El formulario valida en el navegador (Luhn, vencimiento, CVV) y el servidor repite la validación.

## Flujo

1. La tienda genera una `Idempotency-Key` (UUID) por intento de compra y la reutiliza solo si la red falla o el servidor responde 5xx.
2. Sales pide a Catalog los precios vigentes y **calcula el total en el servidor**; el navegador no envía importes.
3. **Aprobado**: en una sola transacción de `sales_db` se reserva la clave, se bloquea el stock (`SELECT … FOR UPDATE` en orden de id), se crea el pedido con su detalle y movimientos `SALIDA`, se descuenta `inventario` y el pago pasa a `aprobado`. Responde `201`.
4. **Rechazado**: solo se registra el intento (`rechazado`, con el motivo). No se crea pedido ni se toca stock. Responde `402`.
5. **Sin stock**: la transacción se revierte completa, responde `409` con «No se realizó ningún cobro».
6. **Repetición** (doble clic, reintento): la misma clave devuelve el resultado original con `repetido: true`; nunca se cobra dos veces. `UNIQUE (usuario_id, clave_idempotencia)` lo garantiza aunque lleguen dos peticiones a la vez.
7. **Cancelación**: al cancelar un pedido pagado se devuelve el stock y el pago pasa a `reembolsado` en la misma transacción.

## Endpoints (vía Gateway, `http://localhost:3000`)

| Método y ruta | Acceso | Descripción |
|---|---|---|
| `GET /api/pagos/tarjetas-prueba` | Público | Lista de tarjetas de prueba. |
| `POST /api/pagos/checkout` | Cliente o admin | Encabezado `Idempotency-Key: <uuid>`. Cuerpo: `{ "items": [{ "variante_id": 1, "cantidad": 2 }], "entrega": { "lat", "lng", "direccion", "telefono", "referencia"?, "tipo_envio": "hoy" o "manana" }, "tarjeta": { "numero", "titular", "vencimiento": "MM/AA", "cvv" } }`. Respuestas: `201`, `200` (repetido), `400`, `402`, `409`, `502`/`504`. |
| `GET /api/pagos` | Cliente: los suyos; admin: todos | Historial de pagos. |
| `GET /api/pagos/:referencia` | Dueño o admin | Un pago (`SIM-…`). |

`GET /api/pedidos` y `GET /api/pedidos/:id` incluyen `estado_pago` (`aprobado`, `reembolsado`, `sin_pago` para pedidos anteriores).

## Prueba rápida en PowerShell

```powershell
$api = 'http://localhost:3000'
$login = Invoke-RestMethod "$api/api/auth/login" -Method Post -ContentType 'application/json' -Body (@{ correo = 'ana@tienda.test'; password = 'Prueba123!' } | ConvertTo-Json)
$h = @{ Authorization = "Bearer $($login.token)"; 'Idempotency-Key' = [guid]::NewGuid().ToString() }
$cuerpo = @{
    items = @(@{ variante_id = 1; cantidad = 1 })
    entrega = @{ lat = -0.19; lng = -78.47; direccion = 'Calle de prueba 123'; telefono = '0990000000'; tipo_envio = 'hoy' }
    tarjeta = @{ numero = '4242424242424242'; titular = 'CLIENTE PRUEBA'; vencimiento = '12/30'; cvv = '123' }
} | ConvertTo-Json -Depth 4
Invoke-RestMethod "$api/api/pagos/checkout" -Method Post -Headers $h -ContentType 'application/json' -Body $cuerpo
# Repetir con la misma $h devuelve el mismo pago con repetido = true.
Invoke-RestMethod "$api/api/pagos/checkout" -Method Post -Headers $h -ContentType 'application/json' -Body $cuerpo
```

Usa una variante que exista en tu base de prueba.
