// Endpoints del servicio de pagos usados en el checkout.
import { apiFetch } from '../../shared/api/api';

export const obtenerTarjetasPrueba = () => apiFetch('/api/pagos/tarjetas-prueba');

export const pagarPedido = (cuerpo, claveIdempotencia) => apiFetch('/api/pagos/checkout', {
  method: 'POST',
  headers: { 'Idempotency-Key': claveIdempotencia },
  body: cuerpo,
});
