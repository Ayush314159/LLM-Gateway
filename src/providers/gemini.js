// Calls Google Gemini's native generateContent API and converts OpenAI <-> Gemini formats.
// Used by the router as the secondary fallback provider after Groq.

const config = require('../config');

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const TIMEOUT_MS = 20000;

function createProviderError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// Convert OpenAI-style messages ([{ role, content }]) into Gemini's payload shape:
// - OpenAI 'system' messages are extracted into Gemini's top-level `systemInstruction`.
// - OpenAI 'assistant' role maps to Gemini 'model'; 'user' stays 'user'.
// - Each message's `content` string becomes `parts: [{ text }]`.
function toGeminiPayload({ messages, temperature, max_tokens }) {
  const systemParts = [];
  const contents = [];

  for (const msg of messages) {
    if (msg.role === 'system') {
      systemParts.push({ text: msg.content });
      continue;
    }

    const geminiRole = msg.role === 'assistant' ? 'model' : 'user';
    contents.push({
      role: geminiRole,
      parts: [{ text: msg.content }],
    });
  }

  // Gemini requires at least one item in `contents`; fall back if the caller sent only system messages.
  if (contents.length === 0 && systemParts.length > 0) {
    contents.push({ role: 'user', parts: systemParts.splice(0) });
  }

  const payload = { contents };
  if (systemParts.length > 0) {
    payload.systemInstruction = { parts: systemParts };
  }

  const generationConfig = {};
  if (temperature !== undefined) generationConfig.temperature = temperature;
  if (max_tokens !== undefined) generationConfig.maxOutputTokens = max_tokens;
  if (Object.keys(generationConfig).length > 0) {
    payload.generationConfig = generationConfig;
  }

  return payload;
}

async function chat({ messages, temperature, max_tokens }) {
  const apiKey = process.env.GEMINI_API_KEY || config.geminiApiKey;
  const model = process.env.GEMINI_MODEL || config.geminiModel;

  if (!apiKey) {
    throw createProviderError('GEMINI_API_KEY is not configured', 401);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const url = `${GEMINI_BASE_URL}/${encodeURIComponent(model)}:generateContent`;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(toGeminiPayload({ messages, temperature, max_tokens })),
      signal: controller.signal,
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const msg = (data.error && data.error.message) || `Gemini HTTP ${response.status}`;
      throw createProviderError(msg, response.status);
    }

    const parts =
      data.candidates &&
      data.candidates[0] &&
      data.candidates[0].content &&
      data.candidates[0].content.parts;

    if (!Array.isArray(parts) || parts.length === 0) {
      throw createProviderError('Gemini returned no response candidates', 502);
    }

    // Prefer non-thought text parts if the model includes reasoning traces.
    const answerParts = parts.filter((p) => typeof p.text === 'string' && !p.thought);
    const textParts = answerParts.length > 0 ? answerParts : parts.filter((p) => typeof p.text === 'string');
    const text = textParts.map((p) => p.text).join('');

    const usage = data.usageMetadata || {};
    return {
      text,
      prompt_tokens: usage.promptTokenCount || 0,
      completion_tokens: usage.candidatesTokenCount || 0,
      model,
    };
  } catch (err) {
    if (err.name === 'AbortError') {
      throw createProviderError('Gemini request timed out after 20s', 'timeout');
    }
    if (err.status !== undefined) {
      throw err;
    }
    throw createProviderError(err.message || 'Gemini network error', 'network_error');
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { chat };
