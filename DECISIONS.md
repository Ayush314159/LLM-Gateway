# Decisions

- **Express v4 (`^4.21.2`)**: Used Express 4 instead of Express 5 for maximum stability and standard CommonJS middleware patterns.
- **Model pricing in `src/db/seed.sql`**:
  - Groq `llama-3.1-8b-instant`: `$0.05` input / `$0.08` output per 1M tokens.
  - Gemini `gemini-2.5-flash`: `$0.30` input / `$2.50` output per 1M tokens.
  - Mock `mock-model`: `$0` input / `$0` output per 1M tokens.
