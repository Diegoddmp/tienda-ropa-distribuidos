const { logger } = require('./logger');

// Un fallo de rollback obliga a descartar el cliente en release(error).
async function rollback(client, operation) {
    try {
        await client.query('ROLLBACK');
        logger.debug('Transacción revertida', { type: 'transaction', event: 'transaction_rolled_back', operation });
    } catch (error) {
        logger.error('No se pudo revertir la transacción', {
            type: 'transaction', event: 'transaction_rollback_failed', operation
        });
        return error;
    }
}

module.exports = { rollback };
