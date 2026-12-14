const assert = require('node:assert/strict');
const { STATUS_CODES } = require('node:http');

async function assertHttpError(response, status) {
    assert.equal(response.status, status);
    assert.match(response.headers.get('content-type'), /^application\/json\b/);
    const body = await response.json();
    assert.equal(body.success, false);
    assert.equal(body.status, status);
    assert.equal(body.error, STATUS_CODES[status]);
    for (const field of ['message', 'detail', 'action']) assert.ok(body[field]?.trim());
    assert.equal(body.mensaje, body.message);
    assert.equal(new Date(body.timestamp).toISOString(), body.timestamp);
    for (const field of ['stack', 'query', 'sql', 'password', 'token']) assert.ok(!(field in body));
    return body;
}

module.exports = { assertHttpError };
