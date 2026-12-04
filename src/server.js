// Entry point for the LLM Gateway Express server.
// Loads pricing into memory, configures JSON parsing, mounts routes, and starts listening.

const express = require('express');
const config = require('./config');
const { query } = require('./db');
const { loadPricing } = require('./services/logger');
const chatRoute = require('./routes/chat');
const modelsRoute = require('./routes/models');
const adminRoute = require('./routes/admin');

const app = express();
app.use(express.json({ limit: '1mb' }));

// Health check verifies both that Express is responsive and Postgres accepts queries.
app.get('/health', async (req, res) => {
  try {
    await query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch (err) {
    res.status(500).json({
      error: { message: 'Database health check failed', type: 'database_error' },
    });
  }
});

app.use('/v1/chat/completions', chatRoute);
app.use('/v1/models', modelsRoute);
app.use('/admin/keys', adminRoute);

// Handle malformed JSON payloads with the standard error shape.
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: { message: 'Invalid JSON request body', type: 'invalid_request_error' },
    });
  }
  return next(err);
});

app.use((req, res) => {
  res.status(404).json({
    error: { message: `Route not found: ${req.method} ${req.path}`, type: 'not_found_error' },
  });
});

if (require.main === module) {
  loadPricing().finally(() => {
    app.listen(config.port, () => {
      console.log(`LLM Gateway listening on port ${config.port}`);
    });
  });
}

module.exports = app;
