// Deterministic response cache stored in Postgres (response_cache table).
// Checked before calling providers and updated after successful temperature=0 completions.

const crypto = require('crypto');
const config = require('../config');
const { query } = require('../db');

// Only temperature === 0 is deterministic enough to cache safely; missing or higher
// temperatures imply the caller wants varied outputs or default provider sampling.
function isCacheable(temperature) {
  return temperature === 0;
}

// Hash the full normalized request parameters so different models, prompts, or token
// limits never collide in the cache.
function buildCacheKey({ model, messages, temperature, max_tokens }) {
  const normalized = JSON.stringify({
    model: model || null,
    messages,
    temperature,
    max_tokens: max_tokens === undefined ? null : max_tokens,
  });
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

async function getCachedResponse(cacheKey) {
  try {
    const result = await query(
      'SELECT response FROM response_cache WHERE cache_key = $1 AND expires_at > NOW()',
      [cacheKey]
    );
    if (result.rows.length === 0) {
      return null;
    }
    return result.rows[0].response;
  } catch (err) {
    console.error('Cache read failed:', err.message);
    return null;
  }
}

async function saveCachedResponse(cacheKey, responsePayload) {
  const ttlHours = Number(process.env.CACHE_TTL_HOURS) || config.cacheTtlHours;
  try {
    await query(
      `INSERT INTO response_cache (cache_key, response, expires_at)
       VALUES ($1, $2::jsonb, NOW() + make_interval(hours => $3))
       ON CONFLICT (cache_key) DO UPDATE
       SET response = EXCLUDED.response,
           created_at = NOW(),
           expires_at = EXCLUDED.expires_at`,
      [cacheKey, JSON.stringify(responsePayload), ttlHours]
    );
  } catch (err) {
    console.error('Cache write failed:', err.message);
  }
}

module.exports = {
  isCacheable,
  buildCacheKey,
  getCachedResponse,
  saveCachedResponse,
};
