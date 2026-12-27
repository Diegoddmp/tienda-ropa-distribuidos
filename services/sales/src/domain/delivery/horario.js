// Horario de entregas. La tienda VENDE las 24 horas (el pedido, el pago y el aviso al
// administrador llegan siempre), pero los repartidores trabajan en una jornada:
//   - jornada de reparto: lunes a sábado, 08:00 a 16:00
//   - envío normal (por defecto, gratis): sale la siguiente jornada, desde las 08:00
//   - servicio exprés (el cliente lo activa): llega en menos de 1 hora; solo se puede pedir de 09:00 a 15:00
// Funciones puras: reciben la zona horaria y el instante, así se prueban sin esperar al reloj.

const HORARIO = Object.freeze({
    dias: Object.freeze([1, 2, 3, 4, 5, 6]), // 0 = domingo
    jornada: Object.freeze({ inicio: 8 * 60, fin: 16 * 60 }),
    inmediata: Object.freeze({ inicio: 9 * 60, fin: 15 * 60 })
});

const NOMBRE_DIA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

const hhmm = (minutos) => `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;

const TEXTO_HORARIO = `Repartos de lunes a sábado, de ${hhmm(HORARIO.jornada.inicio)} a ${hhmm(HORARIO.jornada.fin)}. `
    + `El servicio exprés se puede activar de ${hhmm(HORARIO.inmediata.inicio)} a ${hhmm(HORARIO.inmediata.fin)}.`;

const TIPOS_ENVIO = Object.freeze(['normal', 'expres']);

/** Fecha (AAAA-MM-DD), minuto del día y día de la semana en la zona de la tienda. */
function momentoEnTienda(zona, ahora = new Date()) {
    const partes = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
        timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(ahora).map(({ type, value }) => [type, value]));
    const fecha = `${partes.year}-${partes.month}-${partes.day}`;
    return { fecha, minutos: Number(partes.hour) * 60 + Number(partes.minute), dia: new Date(`${fecha}T00:00:00Z`).getUTCDay() };
}

function sumarDias(fecha, dias) {
    const d = new Date(`${fecha}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + dias);
    return d.toISOString().slice(0, 10);
}

const esLaborable = (dia) => HORARIO.dias.includes(dia);

function siguienteLaborable(fecha) {
    let siguiente = sumarDias(fecha, 1);
    while (!esLaborable(new Date(`${siguiente}T00:00:00Z`).getUTCDay())) siguiente = sumarDias(siguiente, 1);
    return siguiente;
}

/** ¿Se puede pedir exprés en este instante? */
function expresDisponible(zona, { libre = false } = {}, ahora = new Date()) {
    if (libre) return true;
    const { minutos, dia } = momentoEnTienda(zona, ahora);
    return esLaborable(dia) && minutos >= HORARIO.inmediata.inicio && minutos < HORARIO.inmediata.fin;
}

/** Fecha en que sale el envío normal: la siguiente jornada (en modo demostración, hoy mismo). */
function fechaNormal(zona, { libre = false } = {}, ahora = new Date()) {
    const { fecha } = momentoEnTienda(zona, ahora);
    return libre ? fecha : siguienteLaborable(fecha);
}

/**
 * Cuándo sale un pedido comprado en este instante con el tipo de envío elegido.
 * @returns null si pidió exprés y ya no está disponible; si no,
 *   { fechaEntrega, tipoEnvio: 'hoy'|'manana' (columna de la base), inmediata }
 */
function planificarEntrega(zona, { libre = false, tipo = 'normal' } = {}, ahora = new Date()) {
    if (tipo === 'expres') {
        if (!expresDisponible(zona, { libre }, ahora)) return null;
        return { fechaEntrega: momentoEnTienda(zona, ahora).fecha, tipoEnvio: 'hoy', inmediata: true };
    }
    const fechaEntrega = fechaNormal(zona, { libre }, ahora);
    return { fechaEntrega, tipoEnvio: fechaEntrega === momentoEnTienda(zona, ahora).fecha ? 'hoy' : 'manana', inmediata: false };
}

/** ¿Los repartidores están trabajando ahora? */
function enJornada(zona, { libre = false } = {}, ahora = new Date()) {
    if (libre) return true;
    const { minutos, dia } = momentoEnTienda(zona, ahora);
    return esLaborable(dia) && minutos >= HORARIO.jornada.inicio && minutos < HORARIO.jornada.fin;
}

/** «hoy», «mañana» o «el lunes 28/12», para los textos. */
function cuandoSale(fechaEntrega, zona, ahora = new Date()) {
    const { fecha } = momentoEnTienda(zona, ahora);
    if (fechaEntrega <= fecha) return 'hoy';
    if (fechaEntrega === sumarDias(fecha, 1)) return 'mañana';
    const [, mes, dia] = fechaEntrega.split('-');
    return `el ${NOMBRE_DIA[new Date(`${fechaEntrega}T00:00:00Z`).getUTCDay()]} ${dia}/${mes}`;
}

/** Lo que la tienda muestra antes de pagar. */
function presentarHorario(zona, opciones, ahora = new Date()) {
    const normal = fechaNormal(zona, opciones, ahora);
    return {
        texto: opciones?.libre ? 'Modo demostración: las entregas salen a cualquier hora.' : TEXTO_HORARIO,
        jornada: { desde: hhmm(HORARIO.jornada.inicio), hasta: hhmm(HORARIO.jornada.fin) },
        expres: { desde: hhmm(HORARIO.inmediata.inicio), hasta: hhmm(HORARIO.inmediata.fin), disponible: expresDisponible(zona, opciones, ahora) },
        normal: { fecha_entrega: normal, sale: cuandoSale(normal, zona, ahora) },
        en_jornada: enJornada(zona, opciones, ahora),
        libre: Boolean(opciones?.libre)
    };
}

module.exports = {
    HORARIO, TEXTO_HORARIO, TIPOS_ENVIO, momentoEnTienda, planificarEntrega, expresDisponible, enJornada, cuandoSale, presentarHorario, siguienteLaborable, hhmm
};
