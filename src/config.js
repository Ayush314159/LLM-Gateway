// Loads environment variables from .env and exports gateway settings.
// Used across startup, providers, middleware, and routing to keep configuration in one place.

require('dotenv').config();

module.exports = {
  port: Number(process.env.PORT) || 3000,
  databaseUrl: process.env.DATABASE_URL,
  adminToken: process.env.ADMIN_TOKEN,
  groqApiKey: process.env.GROQ_API_KEY,
  groqModel: process.env.GROQ_MODEL,
  geminiApiKey: process.env.GEMINI_API_KEY,
  geminiModel: process.env.GEMINI_MODEL,
  cacheTtlHours: Number(process.env.CACHE_TTL_HOURS) || 24,
  // Order in which the router tries providers when no specific model is matched first.
  providerOrder: ['groq', 'gemini', 'mock'],
};
