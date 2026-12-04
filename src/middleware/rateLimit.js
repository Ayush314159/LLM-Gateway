// Enforces a fixed 1-minute per-key request limit using an in-memory counter map.
// Runs right after auth.js on /v1/chat/completions and logs 429 outcomes to Postgres.

const { logRequest } = require('../services/logger');

const WINDOW_MS = 60 * 1000;

// Known limitation: this state lives only in Node.js memory, so counters reset on server
// restart and are not shared across multiple gateway instances (for production scale, use Redis).
const windows = {};

async function rateLimit(req, res, next) {
  const key = req.apiKey;
  if (!key) {
    return next();
  }

  const now = Date.now();
  let entry = windows[key.id];

  if (!entry || now - entry.windowStart >= WINDOW_MS) {
    entry = { windowStart: now, count: 0 };
    windows[key.id] = entry;
  }

  if (entry.count >= key.rate_limit_per_min) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.windowStart + WINDOW_MS - now) / 1000));
    const latencyMs = req.requestStartTime ? Date.now() - req.requestStartTime : 0;

    res.set('Retry-After', String(retryAfterSec));

    await logRequest({
      apiKeyId: key.id,
      status: 'rate_limited',
      latencyMs,
      errorMessage: `Rate limit exceeded (${key.rate_limit_per_min}/min)`,
    });

    return res.status(429).json({
      error: {
        message: `Rate limit exceeded (${key.rate_limit_per_min} requests/min). Retry after ${retryAfterSec}s.`,
        type: 'rate_limit_error',
      },
    });
  }

  entry.count += 1;
  return next();
}

module.exports = rateLimit;
