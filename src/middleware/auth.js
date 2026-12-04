// Authenticates client requests using Bearer API keys (gw_...) against Postgres.
// Runs first on /v1/* routes and attaches req.apiKey for rate limiting and logging.

const crypto = require('crypto');
const { query } = require('../db');

// Store and compare only SHA-256 hashes so a leaked database never exposes plain API keys.
function hashApiKey(rawKey) {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

function generateApiKey() {
  return `gw_${crypto.randomBytes(16).toString('hex')}`;
}

async function auth(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({
      error: { message: 'Missing or invalid Authorization Bearer header', type: 'authentication_error' },
    });
  }

  const rawKey = header.slice('Bearer '.length).trim();
  if (!rawKey.startsWith('gw_')) {
    return res.status(401).json({
      error: { message: 'Invalid API key format', type: 'authentication_error' },
    });
  }

  try {
    const keyHash = hashApiKey(rawKey);
    const result = await query(
      'SELECT id, name, rate_limit_per_min, is_active FROM api_keys WHERE key_hash = $1',
      [keyHash]
    );

    if (result.rows.length === 0 || !result.rows[0].is_active) {
      return res.status(401).json({
        error: { message: 'Invalid or inactive API key', type: 'authentication_error' },
      });
    }

    const row = result.rows[0];
    req.apiKey = {
      id: row.id,
      name: row.name,
      rate_limit_per_min: row.rate_limit_per_min,
    };
    return next();
  } catch (err) {
    return res.status(500).json({
      error: { message: 'Authentication check failed', type: 'internal_error' },
    });
  }
}

module.exports = auth;
module.exports.hashApiKey = hashApiKey;
module.exports.generateApiKey = generateApiKey;
