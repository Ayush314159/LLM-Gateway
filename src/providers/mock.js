// Simulated LLM provider for testing retries, fallback, and failure handling.
// Waits 100-300 ms and fails with HTTP 503 according to MOCK_FAILURE_RATE in .env.

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function chat({ messages }) {
  // Read on every call so updating .env and restarting (or overriding env in tests) takes effect immediately.
  const failureRate = Number(process.env.MOCK_FAILURE_RATE ?? 0);
  const delayMs = 100 + Math.floor(Math.random() * 201);
  await sleep(delayMs);

  if (Math.random() < failureRate) {
    const err = new Error('Mock provider simulated 503 failure');
    err.status = 503;
    throw err;
  }

  const lastMessage = messages[messages.length - 1];
  const promptChars = messages.reduce((sum, m) => sum + (m.content ? m.content.length : 0), 0);
  const text = `[mock-model] Simulated reply to: "${lastMessage.content.slice(0, 80)}"`;

  return {
    text,
    prompt_tokens: Math.max(1, Math.ceil(promptChars / 4)),
    completion_tokens: Math.max(1, Math.ceil(text.length / 4)),
    model: 'mock-model',
  };
}

module.exports = { chat };
