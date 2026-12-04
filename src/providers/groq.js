// Calls the Groq Chat Completions API (OpenAI-compatible) with a 20-second timeout.
// Used by the router (and Phase 2 chat route) as the primary LLM provider.

const config = require('../config');

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const TIMEOUT_MS = 20000;

function createProviderError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function chat({ messages, temperature, max_tokens }) {
  const apiKey = process.env.GROQ_API_KEY || config.groqApiKey;
  const model = process.env.GROQ_MODEL || config.groqModel;

  if (!apiKey) {
    throw createProviderError('GROQ_API_KEY is not configured', 401);
  }

  // AbortController cancels the HTTP request if Groq hangs beyond 20 seconds.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  const body = { model, messages };
  if (temperature !== undefined) body.temperature = temperature;
  if (max_tokens !== undefined) body.max_tokens = max_tokens;

  try {
    const response = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const msg = (data.error && data.error.message) || `Groq HTTP ${response.status}`;
      throw createProviderError(msg, response.status);
    }

    const text = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (typeof text !== 'string') {
      throw createProviderError('Groq returned an unexpected response shape', 502);
    }

    const usage = data.usage || {};
    return {
      text,
      prompt_tokens: usage.prompt_tokens || 0,
      completion_tokens: usage.completion_tokens || 0,
      model: data.model || model,
    };
  } catch (err) {
    if (err.name === 'AbortError') {
      throw createProviderError('Groq request timed out after 20s', 'timeout');
    }
    if (err.status !== undefined) {
      throw err;
    }
    // Network/DNS failures have no HTTP status; mark them so the router can retry them.
    throw createProviderError(err.message || 'Groq network error', 'network_error');
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { chat };
