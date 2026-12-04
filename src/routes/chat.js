// Handles POST /v1/chat/completions in OpenAI chat format.
// Flow: timer -> auth -> rateLimit -> validate -> cache check -> router -> save cache -> log -> respond.

const crypto = require('crypto');
const express = require('express');
const auth = require('../middleware/auth');
const rateLimit = require('../middleware/rateLimit');
const { routeChat } = require('../services/router');
const { isCacheable, buildCacheKey, getCachedResponse, saveCachedResponse } = require('../services/cache');
const { calculateCost, logRequest } = require('../services/logger');

const router = express.Router();
const ALLOWED_ROLES = new Set(['system', 'user', 'assistant']);

function startTimer(req, res, next) {
  req.requestStartTime = Date.now();
  next();
}

function validateChatBody(body) {
  if (!body || typeof body !== 'object') {
    return 'Request body must be a JSON object';
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return 'Field "messages" must be a non-empty array';
  }
  for (let i = 0; i < body.messages.length; i += 1) {
    const msg = body.messages[i];
    if (!msg || typeof msg !== 'object') {
      return `messages[${i}] must be an object`;
    }
    if (!ALLOWED_ROLES.has(msg.role)) {
      return `messages[${i}].role must be one of system, user, assistant`;
    }
    if (typeof msg.content !== 'string' || msg.content.length === 0) {
      return `messages[${i}].content must be a non-empty string`;
    }
  }
  if (body.temperature !== undefined && (typeof body.temperature !== 'number' || Number.isNaN(body.temperature))) {
    return 'Field "temperature" must be a number';
  }
  if (body.max_tokens !== undefined && (!Number.isInteger(body.max_tokens) || body.max_tokens <= 0)) {
    return 'Field "max_tokens" must be a positive integer';
  }
  return null;
}

router.post('/', startTimer, auth, rateLimit, async (req, res) => {
  const startTime = req.requestStartTime || Date.now();
  const validationError = validateChatBody(req.body);
  if (validationError) {
    await logRequest({
      apiKeyId: req.apiKey.id,
      status: 'error',
      latencyMs: Date.now() - startTime,
      errorMessage: validationError,
    });
    return res.status(400).json({
      error: { message: validationError, type: 'invalid_request_error' },
    });
  }

  const { model, messages, temperature, max_tokens } = req.body;
  const cacheable = isCacheable(temperature);
  const cacheKey = cacheable ? buildCacheKey({ model, messages, temperature, max_tokens }) : null;

  if (cacheable) {
    const cached = await getCachedResponse(cacheKey);
    if (cached) {
      const latencyMs = Date.now() - startTime;
      const cachedProvider = (cached.x_gateway && cached.x_gateway.provider) || null;
      const usage = cached.usage || {};

      const responseBody = {
        ...cached,
        x_gateway: {
          ...(cached.x_gateway || {}),
          provider: cachedProvider,
          cache_hit: true,
          attempts: 0,
          latency_ms: latencyMs,
          cost_usd: 0,
        },
      };

      await logRequest({
        apiKeyId: req.apiKey.id,
        provider: cachedProvider,
        model: cached.model || null,
        status: 'success',
        promptTokens: usage.prompt_tokens || 0,
        completionTokens: usage.completion_tokens || 0,
        costUsd: 0,
        latencyMs,
        cacheHit: true,
        attempts: 0,
      });

      return res.json(responseBody);
    }
  }

  try {
    const { result, provider, attempts } = await routeChat({
      model,
      messages,
      temperature,
      max_tokens,
    });
    const latencyMs = Date.now() - startTime;
    const costUsd = await calculateCost(
      provider,
      result.model,
      result.prompt_tokens,
      result.completion_tokens
    );

    const responseBody = {
      id: `chatcmpl-${crypto.randomBytes(12).toString('hex')}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: result.model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: result.text },
          finish_reason: 'stop',
        },
      ],
      usage: {
        prompt_tokens: result.prompt_tokens,
        completion_tokens: result.completion_tokens,
        total_tokens: result.prompt_tokens + result.completion_tokens,
      },
      x_gateway: {
        provider,
        cache_hit: false,
        attempts,
        latency_ms: latencyMs,
        cost_usd: costUsd,
      },
    };

    if (cacheable) {
      await saveCachedResponse(cacheKey, responseBody);
    }

    await logRequest({
      apiKeyId: req.apiKey.id,
      provider,
      model: result.model,
      status: 'success',
      promptTokens: result.prompt_tokens,
      completionTokens: result.completion_tokens,
      costUsd,
      latencyMs,
      cacheHit: false,
      attempts,
    });

    return res.json(responseBody);
  } catch (err) {
    const latencyMs = Date.now() - startTime;
    await logRequest({
      apiKeyId: req.apiKey.id,
      status: 'error',
      latencyMs,
      attempts: err.attempts || 0,
      errorMessage: err.message || 'All providers failed',
    });
    return res.status(502).json({
      error: { message: err.message || 'All providers failed', type: 'upstream_error' },
    });
  }
});

module.exports = router;
