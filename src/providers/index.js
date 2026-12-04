// Registry exporting all configured LLM providers under uniform names.
// Used by services/router.js to invoke providers by key from config.providerOrder.

const groq = require('./groq');
const gemini = require('./gemini');
const mock = require('./mock');

module.exports = {
  groq,
  gemini,
  mock,
};
