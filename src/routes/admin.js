// Admin API routes for creating, listing, and updating gateway API keys.
// Mounted at /admin/keys behind adminAuth so only operators can manage client keys.

const express = require('express');
const { query } = require('../db');
const adminAuth = require('../middleware/adminAuth');
const { generateApiKey, hashApiKey } = require('../middleware/auth');

const router = express.Router();
router.use(adminAuth);

// POST /admin/keys - creates a new key and returns the plain key once.
router.post('/', async (req, res) => {
  const { name, rate_limit_per_min } = req.body || {};

  if (typeof name !== 'string' || name.trim().length === 0) {
    return res.status(400).json({
      error: { message: 'Field "name" must be a non-empty string', type: 'invalid_request_error' },
    });
  }

  let limit = 20;
  if (rate_limit_per_min !== undefined) {
    if (!Number.isInteger(rate_limit_per_min) || rate_limit_per_min <= 0) {
      return res.status(400).json({
        error: { message: 'Field "rate_limit_per_min" must be a positive integer', type: 'invalid_request_error' },
      });
    }
    limit = rate_limit_per_min;
  }

  try {
    const plainKey = generateApiKey();
    const keyHash = hashApiKey(plainKey);
    const result = await query(
      `INSERT INTO api_keys (name, key_hash, rate_limit_per_min)
       VALUES ($1, $2, $3)
       RETURNING id, name, rate_limit_per_min, is_active, created_at`,
      [name.trim(), keyHash, limit]
    );

    const row = result.rows[0];
    return res.status(201).json({
      id: row.id,
      name: row.name,
      key: plainKey,
      rate_limit_per_min: row.rate_limit_per_min,
      is_active: row.is_active,
      created_at: row.created_at,
    });
  } catch (err) {
    console.error('Failed to create API key:', err.message);
    return res.status(500).json({
      error: { message: 'Failed to create API key', type: 'database_error' },
    });
  }
});

// GET /admin/keys - lists key metadata without ever exposing key_hash.
router.get('/', async (req, res) => {
  try {
    const result = await query(
      'SELECT id, name, rate_limit_per_min, is_active, created_at FROM api_keys ORDER BY id ASC'
    );
    return res.json({ data: result.rows });
  } catch (err) {
    return res.status(500).json({
      error: { message: 'Failed to list API keys', type: 'database_error' },
    });
  }
});

// PATCH /admin/keys/:id - toggles is_active or updates rate_limit_per_min.
router.patch('/:id', async (req, res) => {
  const keyId = Number(req.params.id);
  if (!Number.isInteger(keyId) || keyId <= 0) {
    return res.status(400).json({
      error: { message: 'Invalid key id', type: 'invalid_request_error' },
    });
  }

  const { is_active, rate_limit_per_min } = req.body || {};
  const updates = [];
  const params = [];

  if (is_active !== undefined) {
    if (typeof is_active !== 'boolean') {
      return res.status(400).json({
        error: { message: 'Field "is_active" must be a boolean', type: 'invalid_request_error' },
      });
    }
    params.push(is_active);
    updates.push(`is_active = $${params.length}`);
  }

  if (rate_limit_per_min !== undefined) {
    if (!Number.isInteger(rate_limit_per_min) || rate_limit_per_min <= 0) {
      return res.status(400).json({
        error: { message: 'Field "rate_limit_per_min" must be a positive integer', type: 'invalid_request_error' },
      });
    }
    params.push(rate_limit_per_min);
    updates.push(`rate_limit_per_min = $${params.length}`);
  }

  if (updates.length === 0) {
    return res.status(400).json({
      error: { message: 'Provide is_active and/or rate_limit_per_min to update', type: 'invalid_request_error' },
    });
  }

  try {
    params.push(keyId);
    const result = await query(
      `UPDATE api_keys SET ${updates.join(', ')}
       WHERE id = $${params.length}
       RETURNING id, name, rate_limit_per_min, is_active, created_at`,
      params
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        error: { message: 'API key not found', type: 'not_found_error' },
      });
    }

    return res.json(result.rows[0]);
  } catch (err) {
    return res.status(500).json({
      error: { message: 'Failed to update API key', type: 'database_error' },
    });
  }
});

module.exports = router;
