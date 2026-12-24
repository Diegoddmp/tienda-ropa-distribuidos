// Pasarela SIMULADA con tarjetas de prueba. No hay dinero real ni servicio externo.
// El resultado lo decide el servidor según la tarjeta; el navegador no puede forzarlo.
// Cualquier otro número (aunque sea válido) se rechaza: así no se procesan tarjetas reales.
// Nunca se guarda ni registra el número completo ni el CVV: solo marca y últimos 4 dígitos.
const { AppError } = require('@tienda/shared');
const { PaymentGateway } = require('./PaymentGateway');

const TARJETAS_PRUEBA = Object.freeze([
    { numero: '4242424242424242', marca: 'visa', resultado: 'aprobado', descripcion: 'Pago aprobado' },
    { numero: '5555555555554444', marca: 'mastercard', resultado: 'aprobado', descripcion: 'Pago aprobado' },
    { numero: '378282246310005', marca: 'amex', resultado: 'aprobado', descripcion: 'Pago aprobado' },
    { numero: '4000000000000002', marca: 'visa', resultado: 'rechazado', descripcion: 'Rechazada por el banco emisor' },
    { numero: '4000000000009995', marca: 'visa', resultado: 'rechazado', descripcion: 'Fondos insuficientes' },
    { numero: '5105105105105100', marca: 'mastercard', resultado: 'rechazado', descripcion: 'Tarjeta reportada como bloqueada' }
]);
const POR_NUMERO = new Map(TARJETAS_PRUEBA.map((t) => [t.numero, t]));
const METODO = 'tarjeta_simulada';

function luhnValido(numero) {
    let suma = 0;
    let doble = false;
    for (let i = numero.length - 1; i >= 0; i--) {
        let digito = Number(numero[i]);
        if (doble) {
            digito *= 2;
            if (digito > 9) digito -= 9;
        }
        suma += digito;
        doble = !doble;
    }
    return suma % 10 === 0;
}

// Valida los datos de la tarjeta y devuelve { tarjeta, ultimos4 }. Lanza AppError(400).
function validarTarjeta(datos, ahora = new Date()) {
    if (!datos || typeof datos !== 'object') throw new AppError(400, 'Faltan los datos de la tarjeta');

    const numero = typeof datos.numero === 'string' ? datos.numero.replace(/[\s-]/g, '') : '';
    if (!/^\d{13,19}$/.test(numero) || !luhnValido(numero)) {
        throw new AppError(400, 'El número de tarjeta no es válido');
    }

    const tarjeta = POR_NUMERO.get(numero);
    if (!tarjeta) {
        throw new AppError(400, 'Solo se aceptan tarjetas de prueba', {
            detail: 'Este es un pago simulado: no se procesan tarjetas reales.',
            action: 'Use una de las tarjetas de prueba indicadas en el checkout.'
        });
    }

    const titular = typeof datos.titular === 'string' ? datos.titular.trim() : '';
    if (!/^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ' .-]{3,100}$/.test(titular)) {
        throw new AppError(400, 'Ingrese el nombre del titular como aparece en la tarjeta');
    }

    const vencimiento = typeof datos.vencimiento === 'string' ? datos.vencimiento.trim() : '';
    const partes = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(vencimiento);
    if (!partes) throw new AppError(400, 'La fecha de vencimiento debe tener el formato MM/AA');
    const mes = Number(partes[1]);
    const anio = 2000 + Number(partes[2]);
    // La tarjeta vale hasta el último día del mes indicado.
    const finDeMes = Date.UTC(anio, mes, 1);
    if (finDeMes <= ahora.getTime()) throw new AppError(400, 'La tarjeta está vencida');
    if (anio > ahora.getUTCFullYear() + 20) throw new AppError(400, 'La fecha de vencimiento no es válida');

    const cvv = typeof datos.cvv === 'string' ? datos.cvv.trim() : '';
    const digitosCvv = tarjeta.marca === 'amex' ? 4 : 3;
    if (!new RegExp(`^\\d{${digitosCvv}}$`).test(cvv)) {
        throw new AppError(400, `El código de seguridad debe tener ${digitosCvv} dígitos`);
    }

    return { tarjeta, ultimos4: numero.slice(-4) };
}

class SimulatedCardGateway extends PaymentGateway {
    constructor({ reloj = () => new Date() } = {}) {
        super();
        this.reloj = reloj;
    }

    autorizar(datosTarjeta) {
        const { tarjeta, ultimos4 } = validarTarjeta(datosTarjeta, this.reloj());
        return {
            aprobado: tarjeta.resultado === 'aprobado',
            metodo: METODO,
            marca: tarjeta.marca,
            ultimos4,
            motivo: tarjeta.descripcion
        };
    }

    // Lista pública para el checkout (son números de prueba conocidos, no datos sensibles).
    infoPublica() {
        return {
            simulado: true,
            moneda: 'USD',
            tarjetas: TARJETAS_PRUEBA.map(({ numero, marca, resultado, descripcion }) => ({ numero, marca, resultado, descripcion }))
        };
    }
}

module.exports = { SimulatedCardGateway, validarTarjeta, luhnValido, TARJETAS_PRUEBA };
