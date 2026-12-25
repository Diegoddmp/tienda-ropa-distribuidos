import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENVIO_VACIO, cuerpoEnvio, validarEnvio } from '../src/features/checkout/envio.js';

test('datos de entrega: exige lugar, dirección y teléfono', () => {
  assert.deepEqual(Object.keys(validarEnvio(ENVIO_VACIO)), ['punto', 'direccion', 'telefono']);
  const completo = { ...ENVIO_VACIO, punto: { lat: 1, lng: 2 }, direccion: ' Calle Uno 12 ', telefono: '+593 99 123 4567' };
  assert.deepEqual(validarEnvio(completo), {});
  assert.deepEqual(cuerpoEnvio(completo), { lat: 1, lng: 2, direccion: 'Calle Uno 12', referencia: '', telefono: '+593 99 123 4567', tipo_envio: 'hoy' });
});
