import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { PERMISOS } from '../src/features/auth/permisos.js';
import { siguientesEstados, esEstadoFinal } from '../src/features/admin/transiciones.js';

const require = createRequire(import.meta.url);
const compartido = require('../../packages/shared/src/security/permissions.js');
const { TRANSICIONES } = require('../../services/sales/src/domain/OrderStatus.js');
const { permisoParaEstado } = require('../../services/sales/src/domain/orderPermissions.js');

test('los permisos de la interfaz existen con el mismo valor en el backend', () => {
  for (const [clave, valor] of Object.entries(PERMISOS)) assert.equal(compartido.PERMISOS[clave], valor, clave);
});

// «enviado» no tiene botón: ese paso lo da la ventana Repartos.
test('la interfaz ofrece exactamente los cambios de estado que acepta Sales', () => {
  for (const rol of Object.values(compartido.ROLES)) {
    const puede = (permiso) => compartido.tienePermiso({ rol }, permiso);
    for (const [estado, siguientes] of Object.entries(TRANSICIONES)) {
      assert.deepEqual(siguientesEstados(estado, puede), siguientes.filter((s) => s !== 'enviado' && puede(permisoParaEstado(s))), `${rol}: ${estado}`);
      assert.equal(esEstadoFinal(estado), siguientes.length === 0);
    }
  }
});
