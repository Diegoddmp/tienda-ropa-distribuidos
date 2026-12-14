const express = require('express');

const authRoutes = express.Router();

function health(_req, res) {
    res.json({ status: 'ok' });
}

authRoutes.get('/health', health);

module.exports = { authRoutes, health };
