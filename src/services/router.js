// Routes chat requests across providers with exponential-backoff retries and fallback.
// Called by routes/chat.js on a cache miss; returns { result, provider, attempts }.

const config = require('../config');
const providers = require('../providers');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Only transient failures should be retried on the same provider.
// Permanent client/auth/not-found errors (400/401/403/404) fail fast to the next provider.
function isRetryableError(err) {
  const status = err && err.status;
  if (status === 'timeout' || status === 'network_error') return true;
  if (status === 429) return true;
  if (typeof status === 'number' && status >= 500 && status < 600) return true;
  return false;
}

// Build the ordered list of providers to try.
// Always uses config.providerOrder (groq -> gemini -> mock), moving the requested model's provider first if matched.
function buildProviderOrder(requestedModel) {
  const envOrder = process.env.PROVIDER_ORDER
    ? process.env.PROVIDER_ORDER.split(',').map((s) => s.trim()).filter(Boolean)
    : null;
  const baseOrder = envOrder && envOrder.length > 0 ? envOrder : [...config.providerOrder];

  if (!requestedModel) {
    return baseOrder;
  }

  const groqModel = process.env.GROQ_MODEL || config.groqModel;
  const geminiModel = process.env.GEMINI_MODEL || config.geminiModel;

  let preferred = null;
  if (requestedModel === groqModel) preferred = 'groq';
  else if (requestedModel === geminiModel) preferred = 'gemini';
  else if (requestedModel === 'mock-model' || requestedModel === 'mock') preferred = 'mock';

  if (!preferred || !baseOrder.includes(preferred)) {
    return baseOrder;
  }

  return [preferred, ...baseOrder.filter((name) => name !== preferred)];
}

async function routeChat({ model, messages, temperature, max_tokens }) {
  const order = buildProviderOrder(model);
  const maxAttemptsPerProvider = Number(process.env.ROUTER_MAX_ATTEMPTS) || 3;

  let totalAttempts = 0;
  let lastError = null;

  for (const providerName of order) {
    const provider = providers[providerName];
    if (!provider) continue;

    for (let attempt = 1; attempt <= maxAttemptsPerProvider; attempt += 1) {
      totalAttempts += 1;
      try {
        const result = await provider.chat({ messages, temperature, max_tokens });
        return { result, provider: providerName, attempts: totalAttempts };
      } catch (err) {
        lastError = err;

        const hasMoreAttempts = attempt < maxAttemptsPerProvider;
        if (!hasMoreAttempts || !isRetryableError(err)) {
          break;
        }

        // Exponential backoff (500ms, then 1000ms) gives overloaded upstreams room to recover;
        // random 0-100ms jitter spreads out concurrent retries so clients don't collide again.
        const backoffMs = 500 * Math.pow(2, attempt - 1);
        const jitterMs = Math.floor(Math.random() * 101);
        await sleep(backoffMs + jitterMs);
      }
    }
  }

  const detail = (lastError && lastError.message) || 'Unknown upstream failure';
  const err = new Error(`All providers failed: ${detail}`);
  err.status = 502;
  err.attempts = totalAttempts;
  throw err;
}

module.exports = { routeChat, isRetryableError, buildProviderOrder };
