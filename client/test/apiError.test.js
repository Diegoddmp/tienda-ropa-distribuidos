import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readApiError, publicErrorMessage } from '../src/shared/api/apiError.js';

test('El cliente lee el mensaje actual y el legado y usa un texto seguro para fallos técnicos', async () => {
  const fallback = 'No se pudo completar la operación.';
  const response = new Response(JSON.stringify({
    success: false, status: 409, message: 'Stock insuficiente', mensaje: 'Mensaje legado'
  }), { status: 409 });
  assert.equal(publicErrorMessage(await readApiError(response, fallback), fallback), 'Stock insuficiente');
  const legacy = new Response(JSON.stringify({ mensaje: 'Pedido no encontrado' }), { status: 404 });
  assert.equal(publicErrorMessage(await readApiError(legacy, fallback), fallback), 'Pedido no encontrado');
  const html = new Response('<html>SQL</html>', { status: 502 });
  assert.equal(publicErrorMessage(await readApiError(html, fallback), fallback), fallback);
  assert.equal(publicErrorMessage(new TypeError('Failed to fetch'), fallback), fallback);
});
