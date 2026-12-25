import { test } from 'node:test';
import assert from 'node:assert/strict';
import { posicionEn, segundosRestantes, segundosTranscurridos, textoRestante } from '../src/features/delivery/recorrido.js';

test('el repartidor avanza solo si el pedido fue enviado y se detiene al llegar', () => {
  const entrega = { estado: 'enviado', duracion_segundos: 100, transcurrido_segundos: 20, recibidaEn: 1000 };
  assert.equal(segundosTranscurridos(entrega, 11_000), 30);
  assert.equal(segundosRestantes(entrega, 11_000), 70);
  assert.equal(segundosTranscurridos(entrega, 9e9), 100);
  assert.equal(segundosTranscurridos({ ...entrega, estado: 'preparando' }, 9e9), 20);
});

test('posición en la ruta y texto del tiempo restante', () => {
  const ruta = [{ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, { lat: 1, lng: 1 }];
  assert.deepEqual(posicionEn(ruta, 0), ruta[0]);
  assert.deepEqual(posicionEn(ruta, 0.75), { lat: 0.5, lng: 1 });
  assert.deepEqual(posicionEn(ruta, 1), ruta[2]);
  assert.equal(textoRestante(65.2), '1 min 06 s');
  assert.equal(textoRestante(-3), '0 s');
});
