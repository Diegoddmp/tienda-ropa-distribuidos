import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { expiracionToken, sesionValida } from '../src/auth/sesion.js';

// JWT de prueba sin firma real: la consola solo lee exp; la firma la valida el backend.
const jwt = (payload) => ['e30', Buffer.from(JSON.stringify(payload)).toString('base64url'), 'firma'].join('.');
const enUnaHora = Math.floor(Date.now() / 1000) + 3600;

test('lee la expiración del JWT y tolera tokens dañados', () => {
  assert.equal(expiracionToken(jwt({ exp: enUnaHora })), enUnaHora * 1000);
  assert.equal(expiracionToken('no-es-un-jwt'), null);
});

test('solo acepta sesiones de administrador vigentes', () => {
  assert.ok(sesionValida({ token: jwt({ exp: enUnaHora }), usuario: { id: 1, rol: 'administrador' } }));
  assert.ok(!sesionValida({ token: jwt({ exp: enUnaHora }), usuario: { id: 2, rol: 'cliente' } }), 'un cliente no entra');
  assert.ok(!sesionValida({ token: jwt({ exp: 1 }), usuario: { id: 1, rol: 'administrador' } }), 'token vencido');
  assert.ok(!sesionValida(null));
});
