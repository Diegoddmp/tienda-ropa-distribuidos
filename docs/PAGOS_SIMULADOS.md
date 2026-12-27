# Pagos simulados con tarjeta

Cómo funciona el pago: no se conecta a ningún banco, solo acepta tarjetas de prueba y guarda la marca y los últimos 4 dígitos. Las tarjetas para probar están en [Pruebas manuales · 2.5](PRUEBAS_MANUALES.md#25-pago-con-tarjeta-simulada). Parte de la documentación de la tienda Lunaria: el índice de todos los documentos está en el [README](../README.md#documentación).

El checkout (`/checkout` en la tienda) cobra con **tarjetas de prueba**. No hay pasarela real: ningún dato sale del sistema, y el servidor rechaza cualquier número que no esté en la lista de prueba (`services/sales/src/domain/payment/SimulatedCardGateway.js`). Nunca se guarda el número completo ni el CVV; del pago solo quedan la marca y los últimos 4 dígitos. El formulario valida en el navegador (Luhn, vencimiento, CVV) y el servidor repite la validación. La lista de tarjetas y cómo probarlas: [Pruebas manuales · Pago con tarjeta simulada](PRUEBAS_MANUALES.md#25-pago-con-tarjeta-simulada).

## Flujo

1. La tienda genera una `Idempotency-Key` (UUID) por intento de compra y la reutiliza solo si la red falla o el servidor responde 5xx.
2. Sales pide a Catalog los precios vigentes y **calcula el total en el servidor**; el navegador no envía importes.
3. **Aprobado**: en una sola transacción de `sales_db` se reserva la clave, se bloquea el stock (`SELECT … FOR UPDATE` en orden de id), se crea el pedido con su detalle y movimientos `SALIDA`, se descuenta `inventario` y el pago pasa a `aprobado`. Responde `201`.
4. **Rechazado**: solo se registra el intento (`rechazado`, con el motivo). No se crea pedido ni se toca stock. Responde `402`.
5. **Sin stock**: la transacción se revierte completa, responde `409` con «No se realizó ningún cobro».
6. **Repetición** (doble clic, reintento): la misma clave devuelve el resultado original con `repetido: true`; nunca se cobra dos veces. `UNIQUE (usuario_id, clave_idempotencia)` lo garantiza aunque lleguen dos peticiones a la vez.
7. **Cancelación**: al cancelar un pedido pagado se devuelve el stock y el pago pasa a `reembolsado` en la misma transacción.

## Endpoints de pagos (vía Gateway, `http://localhost:3000`)

| Método y ruta | Acceso | Descripción |
|---|---|---|
| `GET /api/pagos/tarjetas-prueba` | Público | Lista de tarjetas de prueba. |
| `POST /api/pagos/checkout` | Cliente o admin | Encabezado `Idempotency-Key: <uuid>`. Cuerpo: `{ "items": [{ "variante_id": 1, "cantidad": 2 }], "entrega": { "lat", "lng", "direccion", "telefono", "referencia"?, "tipo_envio": "hoy" o "manana" }, "tarjeta": { "numero", "titular", "vencimiento": "MM/AA", "cvv" } }`. Respuestas: `201`, `200` (repetido), `400`, `402`, `409`, `502`/`504`. |
| `GET /api/pagos` | Cliente: los suyos; admin: todos | Historial de pagos. |
| `GET /api/pagos/:referencia` | Dueño o admin | Un pago (`SIM-…`). |

`GET /api/pedidos` y `GET /api/pedidos/:id` incluyen `estado_pago` (`aprobado`, `reembolsado`, `sin_pago` para pedidos anteriores).
