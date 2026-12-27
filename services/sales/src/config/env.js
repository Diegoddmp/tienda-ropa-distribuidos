// Configuración de Sales leída UNA vez desde variables de entorno.
// El resto del código recibe estos valores; no lee process.env por su cuenta.
const { resolve } = require('node:path');

// Entero positivo o el valor por defecto: una variable mal escrita no debe detener los pedidos.
const segundos = (valor, porDefecto) => (/^[1-9]\d{0,6}$/.test(valor ?? '') ? Number(valor) : porDefecto);

const coordenada = (valor, porDefecto) => (valor?.trim() && Number.isFinite(Number(valor)) ? Number(valor) : porDefecto);

const config = Object.freeze({
    serviceName: 'sales',
    port: Number(process.env.SALES_PORT || 3003),
    host: process.env.SALES_HOST || '127.0.0.1',
    catalogUrl: process.env.CATALOG_URL || 'http://127.0.0.1:3002',
    // Bus de eventos de tiempo real (Redis). Vacío = sin avisos en tiempo real.
    eventBusUrl: process.env.EVENT_BUS_URL || '',
    corsOrigins: ['http://localhost:5173', 'http://localhost:5174', 'http://127.0.0.1:5173', 'http://127.0.0.1:5174'],
    // Los pedidos pagados pasan solos a preparación. Con 'false' el administrador los mueve a mano.
    pedidosAutomaticos: Object.freeze({
        activo: process.env.PEDIDOS_AUTOMATICOS === 'true',
        prepararSegundos: segundos(process.env.PEDIDOS_PREPARAR_SEGUNDOS, 60),
        intervaloMs: 5000
    }),
    // Punto del mapa desde donde salen los pedidos (por defecto, centro norte de Quito).
    tienda: Object.freeze({
        lat: coordenada(process.env.TIENDA_LAT, -0.1807),
        lng: coordenada(process.env.TIENDA_LNG, -78.4838),
        direccion: (process.env.TIENDA_DIRECCION || 'Parque La Carolina, Quito').slice(0, 200),
        // Con esta zona se aplica el horario de entregas (lunes a sábado, 08:00 a 16:00).
        zona: process.env.TIENDA_ZONA || 'America/Guayaquil',
        // Solo para demostraciones: 'true' = sin horario, todo sale de inmediato a cualquier hora.
        horarioLibre: process.env.ENTREGAS_SIN_HORARIO === 'true'
    }),
    // Si el cliente no confirma, la entrega se da por recibida tras este tiempo en la puerta.
    entregaConfirmarSegundos: segundos(process.env.ENTREGA_CONFIRMAR_SEGUNDOS, 120),
    logDir: process.env.LOG_DIR || resolve(__dirname, '../../logs'),
    migrationsDir: resolve(__dirname, '../../migrations')
});

module.exports = { config };
