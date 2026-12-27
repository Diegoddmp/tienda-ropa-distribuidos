// Adaptador HTTP de repartos y repartidores.
const { AppError, idBigintValido } = require('@tienda/shared');
const { PARADAS_MAXIMAS } = require('../domain/delivery/viaje');

function leerId(valor, mensaje) {
    const id = Number(valor);
    if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw new AppError(400, mensaje);
    return id;
}

function leerTexto(valor, maximo, campo) {
    if (typeof valor !== 'string' || !valor.trim() || [...valor.trim()].length > maximo) {
        throw new AppError(400, `Escriba ${campo} (hasta ${maximo} caracteres)`);
    }
    return valor.trim();
}

function leerRepartidor({ nombre, vehiculo, placa, activo = true } = {}) {
    if (typeof activo !== 'boolean') throw new AppError(400, 'El estado del repartidor no es válido');
    return {
        nombre: leerTexto(nombre, 80, 'el nombre'), vehiculo: leerTexto(vehiculo, 60, 'el vehículo'),
        placa: leerTexto(placa, 12, 'la placa').toUpperCase(), activo
    };
}

class DispatchController {
    constructor({ dispatchService }) {
        this.service = dispatchService;
    }

    panel = async (_req, res) => {
        res.status(200).json(await this.service.panel());
    };

    // Vista previa: en qué orden y por qué calles iría el repartidor con estos pedidos.
    plan = async (req, res) => {
        const ids = [...new Set(String(req.query.pedidos ?? '').split(',').filter(Boolean))];
        if (!ids.length || ids.length > PARADAS_MAXIMAS || !ids.every(idBigintValido)) {
            throw new AppError(400, `Elija entre 1 y ${PARADAS_MAXIMAS} pedidos para ver la ruta`);
        }
        const repartidor = req.query.repartidor ? leerId(req.query.repartidor, 'Repartidor no válido') : null;
        res.status(200).json(await this.service.planificar(ids, repartidor));
    };

    despachar = async (req, res) => {
        const { repartidor_id: repartidor, pedidos } = req.body ?? {};
        const ids = Array.isArray(pedidos) ? [...new Set(pedidos.map(String))] : [];
        if (!ids.length || ids.length > PARADAS_MAXIMAS || !ids.every(idBigintValido)) {
            throw new AppError(400, `Elija entre 1 y ${PARADAS_MAXIMAS} pedidos para el reparto`);
        }
        res.status(201).json(await this.service.despachar({
            repartidorId: leerId(repartidor, 'Elija un repartidor'), pedidoIds: ids, usuario: req.usuario
        }));
    };

    crearRepartidor = async (req, res) => {
        res.status(201).json(await this.service.guardarRepartidor(leerRepartidor(req.body)));
    };

    editarRepartidor = async (req, res) => {
        const id = leerId(req.params.id, 'Repartidor inválido');
        res.status(200).json(await this.service.guardarRepartidor({ id, ...leerRepartidor(req.body) }));
    };
}

module.exports = { DispatchController };
