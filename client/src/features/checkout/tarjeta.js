// Utilidades del formulario de tarjeta SIMULADA. No hay pasarela ni dinero real:
// solo se aceptan las tarjetas de prueba que publica Sales (/api/pagos/tarjetas-prueba).
// Un número que no sea de prueba se bloquea aquí y nunca se envía al servidor.

export const MARCAS = {
  visa: { nombre: 'Visa', longitud: 16, cvv: 3, grupos: [4, 4, 4, 4] },
  mastercard: { nombre: 'Mastercard', longitud: 16, cvv: 3, grupos: [4, 4, 4, 4] },
  amex: { nombre: 'American Express', longitud: 15, cvv: 4, grupos: [4, 6, 5] },
};

// Copia local para mostrar ayuda aunque la consulta falle; el servidor decide el resultado.
export const TARJETAS_PRUEBA_RESPALDO = [
  { numero: '4242424242424242', marca: 'visa', resultado: 'aprobado', descripcion: 'Pago aprobado' },
  { numero: '5555555555554444', marca: 'mastercard', resultado: 'aprobado', descripcion: 'Pago aprobado' },
  { numero: '378282246310005', marca: 'amex', resultado: 'aprobado', descripcion: 'Pago aprobado' },
  { numero: '4000000000000002', marca: 'visa', resultado: 'rechazado', descripcion: 'Rechazada por el banco emisor' },
  { numero: '4000000000009995', marca: 'visa', resultado: 'rechazado', descripcion: 'Fondos insuficientes' },
  { numero: '5105105105105100', marca: 'mastercard', resultado: 'rechazado', descripcion: 'Tarjeta reportada como bloqueada' },
];

export function dinero(valor) {
  return `$${Number(valor || 0).toFixed(2)}`;
}

export function soloDigitos(valor) {
  return String(valor || '').replace(/\D/g, '');
}

export function detectarMarca(numero) {
  const d = soloDigitos(numero);
  if (/^3[47]/.test(d)) return 'amex';
  if (/^(5[1-5]|2(2[2-9]|[3-6]\d|7[01]|720))/.test(d)) return 'mastercard';
  if (/^4/.test(d)) return 'visa';
  return null;
}

export function formatearNumero(numero) {
  const marca = detectarMarca(numero);
  const { grupos, longitud } = MARCAS[marca] || MARCAS.visa;
  const d = soloDigitos(numero).slice(0, longitud);
  const partes = [];
  let i = 0;
  for (const g of grupos) {
    if (i >= d.length) break;
    partes.push(d.slice(i, i + g));
    i += g;
  }
  return partes.join(' ');
}

// Vista previa en la tarjeta: completa con • lo que falta.
export function numeroEnTarjeta(numero) {
  const marca = detectarMarca(numero);
  const { grupos, longitud } = MARCAS[marca] || MARCAS.visa;
  const d = soloDigitos(numero).slice(0, longitud).padEnd(longitud, '•');
  const partes = [];
  let i = 0;
  for (const g of grupos) {
    partes.push(d.slice(i, i + g));
    i += g;
  }
  return partes.join(' ');
}

export function formatearVencimiento(valor, anterior = '') {
  const d = soloDigitos(valor).slice(0, 4);
  // Al borrar la barra no se vuelve a insertar de inmediato.
  if (anterior.endsWith('/') && valor.length < anterior.length) return d.slice(0, 1);
  if (d.length === 1 && Number(d) > 1) return `0${d}/`;
  if (d.length >= 2) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return d;
}

export function luhnValido(numero) {
  const d = soloDigitos(numero);
  if (d.length < 13) return false;
  let suma = 0;
  let doble = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = Number(d[i]);
    if (doble) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    suma += n;
    doble = !doble;
  }
  return suma % 10 === 0;
}

export function vencimientoValido(valor, ahora = new Date()) {
  const m = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(valor || '');
  if (!m) return false;
  const finDeMes = Date.UTC(2000 + Number(m[2]), Number(m[1]), 1);
  return finDeMes > ahora.getTime();
}

// Devuelve un objeto { campo: mensaje } con los errores del formulario.
export function validarFormulario({ numero, titular, vencimiento, cvv }, tarjetasPrueba, ahora = new Date()) {
  const errores = {};
  const d = soloDigitos(numero);
  const marca = detectarMarca(d);
  if (!d) errores.numero = 'Ingresa el número de la tarjeta.';
  else if (!marca || d.length !== MARCAS[marca].longitud || !luhnValido(d)) errores.numero = 'El número de tarjeta no es válido.';
  else if (!tarjetasPrueba.some((t) => t.numero === d)) errores.numero = 'Pago simulado: usa una de las tarjetas de prueba.';

  if (!/^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ' .-]{3,100}$/.test((titular || '').trim())) errores.titular = 'Escribe el nombre como aparece en la tarjeta.';
  if (!vencimientoValido(vencimiento, ahora)) errores.vencimiento = /^\d{2}\/\d{2}$/.test(vencimiento || '') ? 'La tarjeta está vencida.' : 'Usa el formato MM/AA.';
  const largoCvv = MARCAS[marca]?.cvv || 3;
  if (!new RegExp(`^\\d{${largoCvv}}$`).test(cvv || '')) errores.cvv = `Debe tener ${largoCvv} dígitos.`;
  return errores;
}
