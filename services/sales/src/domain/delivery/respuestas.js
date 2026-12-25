// Respuestas automáticas del repartidor simulado. La primera regla que coincide gana; una nueva = una entrada.
const { enMinutos } = require('./viaje');

const REGLAS = [
    {
        clave: 'emergencia', patron: /emergencia|urgente|accidente|peligro|robo|ayuda/, avisar: 'emergencia',
        responder: () => 'Entendido, avisé a la tienda ahora mismo. Si hay peligro, llama primero a emergencias. Una persona de la tienda te escribe por aquí.'
    },
    {
        clave: 'ubicacion', patron: /(cambi|otr[ao]|nuev[ao]|mov).*(ubicaci|direcci|lugar|casa|sitio|entrega)|me mud/,
        responder: () => 'Claro. Pulsa «Cambiar lugar de entrega», marca el nuevo punto en el mapa y voy para allá. Verás el recargo antes de confirmar.'
    },
    {
        clave: 'demora', patron: /no estoy|no voy a estar|demor|tard|esper|vecin|porter|guardia/,
        responder: () => 'No te preocupes, te espero unos minutos. Si otra persona lo recibe, dime su nombre por aquí.'
    },
    {
        clave: 'donde', patron: /donde|cuanto falta|a que hora|cuando llega|ya llega|falta mucho/,
        responder: ({ estado, envio, antes, restante }) => {
            if (estado !== 'enviado') return `Tu pedido todavía está en la tienda: sale en el reparto de ${envio === 'manana' ? 'mañana' : 'hoy'}. Te avisamos cuando salga.`;
            if (antes > 0) return `Ya salí. Antes de ti tengo ${antes === 1 ? '1 entrega' : `${antes} entregas`}; llego en unos ${enMinutos(restante)}.`;
            return restante > 0 ? `Voy en camino. Llego en ${enMinutos(restante)} aproximadamente; puedes verme en el mapa.` : 'Ya estoy en el punto de entrega.';
        }
    }
];

const normalizar = (texto) => texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function responderA(texto, contexto) {
    const limpio = normalizar(texto);
    const regla = REGLAS.find(({ patron }) => patron.test(limpio));
    if (!regla) return { avisar: 'mensaje_pedido', respuesta: 'Recibido. Se lo paso a la tienda para que te responda por aquí.' };
    return { avisar: regla.avisar ?? null, respuesta: regla.responder(contexto) };
}

module.exports = { responderA };
