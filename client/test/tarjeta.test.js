import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TARJETAS_PRUEBA_RESPALDO, detectarMarca, formatearNumero, formatearVencimiento,
  luhnValido, numeroEnTarjeta, validarFormulario,
} from '../src/features/checkout/tarjeta.js';

const ahora = new Date('2026-12-14T00:00:00Z');
const valida = { numero: '4242 4242 4242 4242', titular: 'Cliente Prueba', vencimiento: '12/30', cvv: '123' };

test('detecta la marca y formatea el número por grupos', () => {
  assert.equal(detectarMarca('4242'), 'visa');
  assert.equal(detectarMarca('5555'), 'mastercard');
  assert.equal(detectarMarca('3782'), 'amex');
  assert.equal(detectarMarca('9999'), null);
  assert.equal(formatearNumero('4242424242424242999'), '4242 4242 4242 4242');
  assert.equal(formatearNumero('378282246310005'), '3782 822463 10005');
  assert.equal(numeroEnTarjeta('4242'), '4242 •••• •••• ••••');
});

test('vencimiento: inserta la barra y permite borrarla', () => {
  assert.equal(formatearVencimiento('1'), '1');
  assert.equal(formatearVencimiento('3'), '03/');
  assert.equal(formatearVencimiento('1230'), '12/30');
  assert.equal(formatearVencimiento('12', '12/'), '1');
});

test('Luhn y tarjetas de prueba', () => {
  for (const t of TARJETAS_PRUEBA_RESPALDO) assert.ok(luhnValido(t.numero), t.numero);
  assert.ok(!luhnValido('4242424242424241'));
});

test('el formulario bloquea tarjetas que no son de prueba antes de enviarlas', () => {
  assert.deepEqual(validarFormulario(valida, TARJETAS_PRUEBA_RESPALDO, ahora), {});
  assert.match(validarFormulario({ ...valida, numero: '4111 1111 1111 1111' }, TARJETAS_PRUEBA_RESPALDO, ahora).numero, /tarjetas de prueba/);
  assert.match(validarFormulario({ ...valida, vencimiento: '11/26' }, TARJETAS_PRUEBA_RESPALDO, ahora).vencimiento, /vencida/);
  assert.match(validarFormulario({ ...valida, numero: '378282246310005', cvv: '123' }, TARJETAS_PRUEBA_RESPALDO, ahora).cvv, /4 dígitos/);
  assert.ok(validarFormulario({ ...valida, titular: 'X' }, TARJETAS_PRUEBA_RESPALDO, ahora).titular);
});
