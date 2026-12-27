import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENVIO_VACIO, cuerpoEnvio, validarEnvio, minutosEstimados, opcionesDeEnvio } from '../src/features/checkout/envio.js';

test('datos de entrega: exige lugar, dirección y teléfono; por defecto, envío normal', () => {
  assert.deepEqual(Object.keys(validarEnvio(ENVIO_VACIO)), ['punto', 'direccion', 'telefono']);
  const completo = { ...ENVIO_VACIO, punto: { lat: 1, lng: 2 }, direccion: ' Calle Uno 12 ', telefono: '+593 99 123 4567' };
  assert.deepEqual(validarEnvio(completo), {});
  assert.deepEqual(cuerpoEnvio(completo), { lat: 1, lng: 2, direccion: 'Calle Uno 12', referencia: '', telefono: '+593 99 123 4567', tipo_envio: 'normal' });
});

const tienda = { lat: -0.18, lng: -78.48 };
const reparto = { cobertura_km: 15, velocidad_kmh: 20, preparacion_min: 15, expres_max_min: 60 };
const horario = (disponible, sale = 'mañana') => ({
  jornada: { desde: '08:00', hasta: '16:00' }, expres: { desde: '09:00', hasta: '15:00', disponible }, normal: { fecha_entrega: '2026-12-28', sale },
});

test('opciones de envío: normal siempre; exprés con estimado a 20 km/h y solo en su horario', () => {
  // 0,06° de latitud ≈ 6,7 km por cuadras → 21 min de moto + 15 de preparación.
  assert.equal(minutosEstimados(tienda, { lat: -0.24, lng: -78.48 }, reparto), 36);
  const abierto = opcionesDeEnvio({ horario: horario(true), reparto, tienda }, { lat: -0.24, lng: -78.48 });
  assert.deepEqual(abierto.opciones.map((o) => [o.valor, o.disponible, o.titulo]), [['normal', true, 'Llega mañana'], ['expres', true, 'Llega hoy en unos 36 min']]);
  const cerrado = opcionesDeEnvio({ horario: horario(false, 'el lunes 28/12'), reparto, tienda }, null);
  assert.deepEqual(cerrado.opciones.map((o) => [o.valor, o.disponible]), [['normal', true], ['expres', false]]);
  assert.equal(cerrado.opciones[0].titulo, 'Llega el lunes 28/12');
  assert.ok(opcionesDeEnvio({ horario: horario(true), reparto, tienda }, { lat: -0.35, lng: -78.48 }).fuera);
  // Dentro de la ciudad pero a más de 1 hora: solo envío normal.
  const lejos = opcionesDeEnvio({ horario: horario(true), reparto, tienda }, { lat: -0.28, lng: -78.56 }).opciones[1];
  assert.deepEqual([lejos.disponible, lejos.motivo], [false, 'Muy lejos']);
  assert.equal(opcionesDeEnvio({ horario: null }, null), null);
});
