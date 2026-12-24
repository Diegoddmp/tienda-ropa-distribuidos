// Unit of Work sobre PostgreSQL: abre la transacción, confirma o revierte y libera la conexión.
// Los servicios de negocio ya no repiten BEGIN/COMMIT/ROLLBACK/release en cada operación:
//
//   const pedido = await transactions.run('checkout_payment', async (client, tx) => {
//       ...consultas con client...
//       if (yaProcesado) tx.markRollbackOnly();   // cierra con ROLLBACK en vez de COMMIT
//       return resultado;
//   });
//
// Si falla el ROLLBACK, la conexión se descarta (release(error)) para no devolverla rota al pool.

class TransactionManager {
    /** @param {{ pool: import('pg').Pool, logger: import('winston').Logger }} deps */
    constructor({ pool, logger }) {
        this.pool = pool;
        this.logger = logger;
    }

    async run(operation, fn) {
        let client;
        let cerrada = false;
        let errorConexion;
        const control = {
            rollbackOnly: false,
            markRollbackOnly() { this.rollbackOnly = true; }
        };

        try {
            client = await this.pool.connect();
            await client.query('BEGIN');
            const resultado = await fn(client, control);
            if (control.rollbackOnly) {
                await client.query('ROLLBACK');
                cerrada = true;
                return resultado;
            }
            await client.query('COMMIT');
            cerrada = true;
            this.logger.debug('Transacción confirmada', { type: 'transaction', event: 'transaction_committed', operation });
            return resultado;
        } catch (error) {
            if (client && !cerrada) errorConexion = await this.#rollback(client, operation);
            throw error;
        } finally {
            if (client) client.release(errorConexion);
        }
    }

    // Devuelve el error del ROLLBACK (si lo hubo) para descartar la conexión.
    async #rollback(client, operation) {
        try {
            await client.query('ROLLBACK');
            this.logger.debug('Transacción revertida', { type: 'transaction', event: 'transaction_rolled_back', operation });
        } catch (error) {
            this.logger.error('No se pudo revertir la transacción', {
                type: 'transaction', event: 'transaction_rollback_failed', operation
            });
            return error;
        }
    }
}

module.exports = { TransactionManager };
