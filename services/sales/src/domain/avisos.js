// Reglas de los avisos: qué se avisa, a quién y con qué texto («Título: detalle»).
// Sin usuarioId, el aviso es para la administración.
const { enMinutos } = require('./delivery/viaje');

const STOCK_BAJO = 5;

const DIA_DE_SALIDA = { hoy: 'HOY', manana: 'MAÑANA' };

function avisoDeCompra(pedido, unidades, tipoEnvio) {
    return {
        tipo: 'pedido_nuevo',
        pedidoId: pedido.id,
        mensaje: `Por preparar, sale ${DIA_DE_SALIDA[tipoEnvio]}: pedido #${pedido.id} de ${pedido.nombre_cliente}, ${unidades} ${unidades === 1 ? 'prenda' : 'prendas'} por $${pedido.total}`
    };
}

// Solo avisa al CRUZAR el límite, para no repetir el aviso en cada venta de una prenda ya escasa.
function avisoDeStock({ nombre, talla, color }, stockAnterior, stockNuevo) {
    const prenda = `${nombre} (talla ${talla}, ${color})`;
    if (stockNuevo === 0 && stockAnterior > 0) return { tipo: 'agotado', mensaje: `Agotado: ${prenda}` };
    if (stockNuevo < STOCK_BAJO && stockAnterior >= STOCK_BAJO) {
        return { tipo: 'stock_bajo', mensaje: `Por terminarse: ${prenda}, ${stockNuevo === 1 ? 'queda 1' : `quedan ${stockNuevo}`}` };
    }
    return null;
}

const alCliente = (pedido, tipo, mensaje) => ({ tipo, pedidoId: pedido.id, usuarioId: pedido.usuario_id, mensaje });
const aLaTienda = (pedido, tipo, mensaje) => ({ tipo, pedidoId: pedido.id, mensaje });

// Avisos al ENTRAR en cada estado. Un estado nuevo = una entrada.
const POR_ESTADO = {
    preparando: (p) => [
        alCliente(p, 'pedido_estado', `Pedido preparado: tu pedido #${p.id} está listo. Te avisamos cuando salga el repartidor`)
    ],
    entregado: (p) => [aLaTienda(p, 'pedido_entregado', `Pedido entregado: el pedido #${p.id} ya está con ${p.nombre_cliente}`)],
    cancelado: (p) => [alCliente(p, 'pedido_estado', `Pedido cancelado: tu pedido #${p.id} no se enviará`)]
};

// Los pedidos antiguos sin cuenta no tienen a qué cliente avisar.
const conDestinatario = (aviso) => !('usuarioId' in aviso) || (aviso.usuarioId !== null && aviso.usuarioId !== undefined);

const avisosDeEstado = (pedido) => (POR_ESTADO[pedido.estado]?.(pedido) ?? []).filter(conDestinatario);

// Al salir de la tienda: quién lo lleva y en cuánto llega a ESTE cliente.
const avisoDeSalida = (pedido, { nombre, vehiculo, placa }, segundos) => [
    alCliente(pedido, 'pedido_estado', `Va en camino: ${nombre} (${vehiculo}, ${placa}) salió con tu pedido #${pedido.id}. Llega en unos ${enMinutos(segundos)}`)
].filter(conDestinatario);

const avisoDeSiguiente = (pedido, repartidor, segundos) => [
    alCliente(pedido, 'pedido_estado', `Tu entrega es la siguiente: ${repartidor} va hacia tu casa con el pedido #${pedido.id}. Llega en unos ${enMinutos(segundos)}`)
].filter(conDestinatario);

const avisoDeRegreso = (repartidor) => ({ tipo: 'repartidor_libre', mensaje: `Repartidor disponible: ${repartidor} volvió a la tienda` });

const avisosDeLlegada = (pedido, repartidor) => [
    alCliente(pedido, 'llegada', `Llegó tu pedido: ${repartidor} está en tu casa con el pedido #${pedido.id}`),
    aLaTienda(pedido, 'llegada', `Repartidor en destino: ${repartidor} llegó con el pedido #${pedido.id}`)
].filter(conDestinatario);

// Estas palabras hacen que el aviso destaque como emergencia en la campana.
const EMERGENCIA = /emergencia|urgente|accidente|peligro|robo|ayuda/i;

function avisoDeMensajeCliente(pedido, texto) {
    const urgente = EMERGENCIA.test(texto);
    const corto = [...texto].slice(0, 120).join('');
    return aLaTienda(pedido, urgente ? 'emergencia' : 'mensaje_pedido',
        `${urgente ? 'Emergencia' : 'Mensaje'}: ${pedido.nombre_cliente} (pedido #${pedido.id}) escribió «${corto}»`);
}

const avisosDeMensajeTienda = (pedido) => [
    alCliente(pedido, 'mensaje_tienda', `Mensaje de la tienda: te escribieron sobre tu pedido #${pedido.id}`)
].filter(conDestinatario);

module.exports = { STOCK_BAJO, avisoDeCompra, avisoDeStock, avisosDeEstado, avisoDeSalida, avisoDeSiguiente, avisoDeRegreso, avisosDeLlegada, avisoDeMensajeCliente, avisosDeMensajeTienda };
