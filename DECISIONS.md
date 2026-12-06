# Decisions

- **Express v4 (`^4.21.2`)**: Used Express 4 instead of Express 5 for maximum stability and standard CommonJS middleware patterns.
- **Updated model IDs (2026-12-04)**:
  - `llama-3.1-8b-instant` returned `"does not exist or you do not have access to it"` from Groq; replaced recommendation with `openai/gpt-oss-20b` (`$0.17` input / `$0.36` output per 1M tokens, verified on Groq `/openai/v1/models` and `/openai/v1/chat/completions`).
  - `gemini-2.5-flash` returned HTTP 404 (`"no longer available to new users"`) from Gemini; replaced recommendation with `gemini-3.5-flash-lite` (`$0.30` input / `$2.50` output per 1M tokens, per Google's deprecation message and AI Studio pricing docs).
- **Model pricing in `src/db/seed.sql`**:
  - Groq (`GROQ_MODEL` = `openai/gpt-oss-20b`): `$0.17` input / `$0.36` output per 1M tokens.
  - Gemini (`GEMINI_MODEL` = `gemini-3.5-flash-lite`): `$0.30` input / `$2.50` output per 1M tokens.
  - Mock `mock-model`: `$0` input / `$0` output per 1M tokens.
- **DNS fallback in `src/db.js`**: Added a `dns.Resolver` fallback (`8.8.8.8`, `1.1.1.1`) when OS `dns.lookup` fails for the Neon hostname, because the local DNS resolver intermittently returned `EREFUSED`/`ENOTFOUND` for `*.aws.neon.tech`.
- **DNS fallback in `dashboard/app.py`**: Added a `dns.google` DoH `hostaddr` fallback for `psycopg2.connect` when OS DNS fails to translate the Neon hostname, keeping `host` intact for TLS SNI.
