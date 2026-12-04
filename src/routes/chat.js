// Handles POST /v1/chat/completions in OpenAI chat format.
// Authenticates, validates input, delegates to the retry/fallback router, and formats the response.

const crypto = require('crypto');
const express = require('express');
const auth = require('../middleware/auth');
const { routeChat } = require('../services/router');

const router = express.Router();
const ALLOWED_ROLES = new Set(['system', 'user', 'assistant']);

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

router.post('/', auth, async (req, res) => {
  const startTime = Date.now();
  const validationError = validateChatBody(req.body);
  if (validationError) {
    return res.status(400).json({
      error: { message: validationError, type: 'invalid_request_error' },
    });
  }

  const { model, messages, temperature, max_tokens } = req.body;

  try {
    const { result, provider, attempts } = await routeChat({
      model,
      messages,
      temperature,
      max_tokens,
    });
    const latencyMs = Date.now() - startTime;

    return res.json({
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
        cost_usd: 0,
      },
    });
  } catch (err) {
    return res.status(502).json({
      error: { message: err.message || 'All providers failed', type: 'upstream_error' },
    });
  }
});

module.exports = router;
