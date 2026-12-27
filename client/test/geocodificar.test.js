import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nombreCorto } from '../src/features/delivery/geocodificar.js';

test('nombre corto del lugar: calle con número y barrio', () => {
  assert.equal(nombreCorto({ address: { road: 'Avenida Amazonas', house_number: 'N24-03', neighbourhood: 'La Mariscal' } }), 'Avenida Amazonas N24-03, La Mariscal');
  assert.equal(nombreCorto({ address: { suburb: 'Chillogallo' }, name: '' }), 'Chillogallo');
  assert.equal(nombreCorto({ display_name: 'Parque, Quito, Pichincha, Ecuador' }), 'Parque, Quito');
});
