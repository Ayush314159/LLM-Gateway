// Calculates USD request cost from cached model_pricing rows and writes request_logs.
// Called at the end of every chat outcome (success, cache hit, rate_limited, or error).

const { query } = require('../db');

// In-memory map keyed by `${provider}:${model}` -> { inputPer1m, outputPer1m }.
let pricingCache = new Map();
let pricingLoaded = false;

async function loadPricing() {
  try {
    const result = await query('SELECT provider, model, input_per_1m, output_per_1m FROM model_pricing');
    const nextMap = new Map();
    for (const row of result.rows) {
      nextMap.set(`${row.provider}:${row.model}`, {
        inputPer1m: Number(row.input_per_1m) || 0,
        outputPer1m: Number(row.output_per_1m) || 0,
      });
    }
    pricingCache = nextMap;
    pricingLoaded = true;
  } catch (err) {
    console.error('Failed to load model_pricing cache:', err.message);
  }
}

async function calculateCost(provider, model, promptTokens, completionTokens) {
  if (!pricingLoaded) {
    await loadPricing();
  }
  const price = pricingCache.get(`${provider}:${model}`);
  if (!price) return 0;

  const rawCost =
    (promptTokens / 1e6) * price.inputPer1m +
    (completionTokens / 1e6) * price.outputPer1m;

  // Round to 8 decimal places to avoid floating-point noise in JSON responses.
  return Number(rawCost.toFixed(8));
}

// Logging must never break or delay-fail the client's response, so errors are caught and printed.
async function logRequest({
  apiKeyId,
  provider = null,
  model = null,
  status,
  promptTokens = 0,
  completionTokens = 0,
  costUsd = 0,
  latencyMs = 0,
  cacheHit = false,
  attempts = 0,
  errorMessage = null,
}) {
  try {
    await query(
      `INSERT INTO request_logs (
         api_key_id, provider, model, status,
         prompt_tokens, completion_tokens, cost_usd,
         latency_ms, cache_hit, attempts, error_message
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        apiKeyId,
        provider,
        model,
        status,
        promptTokens,
        completionTokens,
        costUsd,
        latencyMs,
        cacheHit,
        attempts,
        errorMessage,
      ]
    );
  } catch (err) {
    console.error('Failed to write request_logs:', err.message);
  }
}

module.exports = { loadPricing, calculateCost, logRequest };
