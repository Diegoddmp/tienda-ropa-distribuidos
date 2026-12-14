// Un fallo de rollback obliga a descartar el cliente en release(error).
async function rollback(client) {
    try {
        await client.query('ROLLBACK');
    } catch (error) {
        return error;
    }
}

module.exports = { rollback };
