# Learning Guide — How the LLM Gateway Works

This guide walks through every file in the project in plain language so you can understand and explain the full system in backend internship interviews.

---

## File-by-File Walkthrough

### Configuration & Database

#### `src/config.js`
- **What it does:** Loads `.env` with `dotenv` and exports ports, keys, model names, cache TTL, and the provider fallback order (`['groq', 'gemini', 'mock']`).
- **Why it exists:** Centralizes environment configuration so you don't scatter `process.env` reads and defaults across every file.
- **Key lines to understand:**
  - `require('dotenv').config()` loads `.env` into `process.env` at startup.
  - `providerOrder: ['groq', 'gemini', 'mock']` defines the default fallback chain.
- **Interview questions it answers:**
  1. *Why shouldn't secrets or model names be hardcoded in source files?* (12-factor config separation between code and environment.)
  2. *What happens if an environment variable is missing?* (Using fallback defaults like `Number(process.env.PORT) || 3000` vs failing fast for required credentials.)

#### `src/db.js`
- **What it does:** Creates a `pg.Pool` connection pool to Neon Postgres and exports `query(text, params)` plus `pool`.
- **Why it exists:** Opening a fresh TCP + TLS Postgres connection for every HTTP request would be slow; a connection pool reuses open connections across requests.
- **Key lines to understand:**
  - `ssl: { rejectUnauthorized: false }` enables TLS for Neon without failing on local root CA differences.
  - `lookupWithFallback` wraps socket DNS lookup so if the local OS DNS resolver fails on `*.aws.neon.tech`, it falls back to `8.8.8.8`/`1.1.1.1` while keeping the hostname intact for TLS SNI.
- **Interview questions it answers:**
  1. *Why use a `Pool` instead of creating a new `Client` on every request?* (Connection reuse avoids TCP/TLS handshake overhead and prevents exhausting database connection limits.)
  2. *Why use parameterized queries (`$1, $2`) instead of string interpolation?* (Prevents SQL injection.)

#### `src/db/schema.sql`, `src/db/seed.sql`, `src/db/setup.js`
- **What they do:** Define the 4 Postgres tables (`api_keys`, `model_pricing`, `request_logs`, `response_cache`), seed initial per-1M-token pricing rows, and run both SQL files idempotently via `npm run db:setup`.
- **Why they exist:** Makes database setup reproducible from an empty Neon database with a single command.
- **Key lines to understand:**
  - `CREATE TABLE IF NOT EXISTS ...` and `ON CONFLICT (provider, model) DO NOTHING` let you re-run `npm run db:setup` safely without wiping existing data.
  - `setup.js` substitutes `__GROQ_MODEL__` and `__GEMINI_MODEL__` from `.env` before executing `seed.sql`.
- **Interview questions it answers:**
  1. *What makes a database setup script idempotent?* (`IF NOT EXISTS` + `ON CONFLICT DO NOTHING`.)
  2. *Why store `api_key_id INT REFERENCES api_keys(id)` as a foreign key?* (Guarantees referential integrity so logs always link to a valid key record.)

---

### Server Entry & Middleware

#### `src/server.js`
- **What it does:** Creates the Express app, loads model pricing into memory, registers JSON parsing, mounts `/health`, `/v1/chat/completions`, `/v1/models`, and `/admin/keys`, handles malformed JSON/404s, and starts listening.
- **Why it exists:** Acts as the main entry point wiring middleware, routes, and startup tasks together.
- **Key lines to understand:**
  - `app.get('/health', ...)` executes `SELECT 1` so load balancers know both Express *and* Postgres are healthy.
  - `loadPricing().finally(() => app.listen(...))` preloads pricing before serving traffic, without crashing startup if the initial DB warm-up fails.
- **Interview questions it answers:**
  1. *Why should `/health` run `SELECT 1` instead of just returning `200 OK`?* (A process can be alive while its database connection is broken; `/health` checks real readiness.)

#### `src/middleware/auth.js`
- **What it does:** Extracts the `Authorization: Bearer gw_...` token, hashes it with SHA-256, looks up `key_hash` in `api_keys`, checks `is_active`, and attaches `req.apiKey`.
- **Why it exists:** Protects `/v1/*` routes and identifies which client key is making each request for rate limiting and cost attribution.
- **Key lines to understand:**
  - `crypto.createHash('sha256').update(rawKey).digest('hex')` ensures raw API keys are never stored in Postgres—only irreversible hashes.
  - `req.apiKey = { id, name, rate_limit_per_min }` passes the authenticated key metadata downstream.
- **Interview questions it answers:**
  1. *Why hash API keys with SHA-256 instead of storing them in plaintext?* (If the database is leaked, attackers cannot use stored hashes as Bearer tokens; unlike user passwords, high-entropy random keys don't need slow bcrypt.)
  2. *Why return `401` for both missing, unknown, and inactive keys?* (Uniform authentication failure handling without leaking key existence.)

#### `src/middleware/adminAuth.js`
- **What it does:** Checks the `X-Admin-Token` header against `ADMIN_TOKEN` from `.env` using `crypto.timingSafeEqual`.
- **Why it exists:** Separates operator permissions (creating/revoking keys) from client permissions (calling models).
- **Key lines to understand:**
  - `crypto.timingSafeEqual(expectedBuf, providedBuf)` compares buffers in constant time so response timing doesn't leak token characters.
- **Interview questions it answers:**
  1. *What is a timing attack and how does `timingSafeEqual` prevent it?* (Standard `===` stops at the first mismatched byte; `timingSafeEqual` checks every byte in constant time.)

#### `src/middleware/rateLimit.js`
- **What it does:** Tracks requests per minute per `key.id` in an in-memory object (`windows`), returning HTTP `429` with a `Retry-After` header and logging `status = 'rate_limited'` if the key exceeds `rate_limit_per_min`.
- **Why it exists:** Prevents one noisy or compromised client key from exhausting upstream provider quotas or inflating bills.
- **Key lines to understand:**
  - `if (now - entry.windowStart >= WINDOW_MS)` resets the fixed 60-second window.
  - `res.set('Retry-After', String(retryAfterSec))` tells well-behaved clients how many seconds to wait.
- **Interview questions it answers:**
  1. *What are the trade-offs of this in-memory fixed-window rate limiter?* (Zero external dependencies and fast, but resets on server restart, isn't shared across multiple server instances, and allows brief bursts at window boundaries.)

---

### Routes & CLI Scripts

#### `src/routes/admin.js`
- **What it does:** Implements `POST /admin/keys` (returns plaintext key once), `GET /admin/keys` (lists metadata without hashes), and `PATCH /admin/keys/:id` (toggles `is_active` or updates `rate_limit_per_min`).
- **Why it exists:** Lets an operator onboard, throttle, or revoke client keys over HTTP without manual SQL.
- **Key lines to understand:**
  - Dynamic `updates` array in `PATCH /:id` validates only provided fields and builds parameterized `$1, $2` SQL.
- **Interview questions it answers:**
  1. *Why return the raw API key only once on `POST /admin/keys`?* (Because only the SHA-256 hash is stored; once lost, the key must be rotated/re-created.)

#### `src/routes/models.js`
- **What it does:** Responds to `GET /v1/models` with the OpenAI-formatted list of configured Groq, Gemini, and mock models.
- **Why it exists:** Allows OpenAI-compatible SDKs and clients to discover available models through the gateway.
- **Key lines to understand:**
  - Returns `{ object: 'list', data: [...] }` behind `auth` middleware.
- **Interview questions it answers:**
  1. *Why follow the OpenAI API schema on gateway endpoints?* (Client apps can switch to the gateway by changing only the base URL and API key.)

#### `src/routes/chat.js`
- **What it does:** Orchestrates the core `POST /v1/chat/completions` pipeline: starts latency timer, runs `auth` and `rateLimit`, validates `messages`/`temperature`/`max_tokens`, checks Postgres cache, calls `router.routeChat`, saves cache, logs cost/latency to Postgres, and returns an OpenAI-shaped completion + `x_gateway`.
- **Why it exists:** It is the single unified entry point for all LLM chat traffic.
- **Key lines to understand:**
  - `startTimer` runs before `auth` so `latency_ms` reflects the true end-to-end gateway processing time.
  - Every branch (`400` validation error, cache hit, upstream `200`, `502` all providers failed) writes a `request_logs` row.
- **Interview questions it answers:**
  1. *Why validate the request body before checking the cache or calling providers?* (Rejects malformed payloads in milliseconds without wasting DB cache lookups or paid LLM calls.)

#### `scripts/createKey.js` & `scripts/loadTest.js`
- **What they do:** `createKey.js` creates an API key from the CLI (`npm run key:create`) by reusing `generateApiKey` and `hashApiKey`; `loadTest.js` sends `N` sequential chat requests (unique or `--same` at `temperature: 0`) and reports average, P95, max latency, cache hits, and providers used.
- **Why they exist:** Enables quick local onboarding and reproducible latency/cache/rate-limit benchmarking without external tools.
- **Key lines to understand:**
  - `percentile(sortedValues, 95)` computes tail latency (P95) rather than relying solely on averages, which hide outliers.
- **Interview questions it answers:**
  1. *Why measure P95 latency in addition to average latency?* (Averages can look healthy even when 5% of users experience multi-second retry tails.)

---

### Providers & Services

#### `src/providers/groq.js`, `src/providers/gemini.js`, `src/providers/mock.js`, `src/providers/index.js`
- **What they do:** Adapt a uniform internal interface `chat({ messages, temperature, max_tokens }) -> { text, prompt_tokens, completion_tokens, model }` onto three different backends: Groq's OpenAI-compatible REST API, Google Gemini's native `generateContent` API, and a simulated mock provider.
- **Why they exist:** Isolates provider-specific URLs, headers, timeouts (`AbortController` at 20s), and payload/response conversions behind one contract (the Adapter pattern).
- **Key lines to understand:**
  - In `gemini.js`, `toGeminiPayload` separates OpenAI `role: 'system'` messages into `systemInstruction`, maps `'assistant'` -> `'model'`, wraps strings in `parts: [{ text }]`, and extracts token counts from `usageMetadata`.
  - In `mock.js`, `MOCK_FAILURE_RATE` is read on every call to simulate `503` outages on demand.
- **Interview questions it answers:**
  1. *How does the gateway make Groq and Gemini interchangeable to the caller?* (Each provider normalizes its request/response shape and error `status` into one common interface.)
  2. *Why attach an `AbortController` timeout to `fetch`?* (Native `fetch` has no default timeout; without one, a hanging upstream would leak open connections indefinitely.)

#### `src/services/router.js`
- **What it does:** Iterates through the provider fallback order (`groq -> gemini -> mock`, or requested model's provider first), retrying transient errors up to 3 times per provider with exponential backoff (`500 ms`, `1000 ms`) plus `0–100 ms` jitter.
- **Why it exists:** Turns flaky individual LLM endpoints into a resilient gateway that recovers automatically from rate limits, 5xx errors, and outages.
- **Key lines to understand:**
  - `isRetryableError(err)` retries `429`, `5xx`, `'timeout'`, and `'network_error'`, but immediately skips to the next provider on `400`/`401`/`403`/`404` (retrying a bad API key wastes time).
  - `backoffMs + jitterMs` prevents synchronized retry storms (thundering herd).
- **Interview questions it answers:**
  1. *Why add random jitter to exponential backoff?* (Without jitter, concurrent requests that failed together will retry at the exact same millisecond and overload the provider again.)
  2. *Which HTTP errors should NOT be retried and why?* (`400`, `401`, `403`, `404` are deterministic client/auth/model errors that won't fix themselves on retry.)

#### `src/services/cache.js`
- **What it does:** Computes a SHA-256 key from `{ model, messages, temperature, max_tokens }` when `temperature === 0`, reads non-expired rows (`expires_at > NOW()`) from `response_cache`, and upserts successful responses with `CACHE_TTL_HOURS`.
- **Why it exists:** Eliminates redundant LLM API calls, cuts latency on repeated deterministic prompts, and reduces token spend to `$0` on hits.
- **Key lines to understand:**
  - `isCacheable(temperature)` returns `temperature === 0` only (omitted or non-zero temperatures expect varied answers).
  - `ON CONFLICT (cache_key) DO UPDATE` safely refreshes expired entries if two requests race.
- **Interview questions it answers:**
  1. *Why cache only `temperature === 0` requests?* (At higher temperatures, LLMs sample randomly and callers expect fresh/diverse responses rather than identical cached text.)

#### `src/services/logger.js`
- **What it does:** Loads `model_pricing` into an in-memory `Map` at startup, computes `cost_usd`, and inserts a row into `request_logs` for every outcome inside a `try/catch`.
- **Why it exists:** Tracks per-key spend, latency, cache hit rate, and failure modes without letting a logging failure break the user's API response.
- **Key lines to understand:**
  - `cost_usd = (promptTokens / 1e6) * inputPer1m + (completionTokens / 1e6) * outputPer1m`.
  - Wrapping `INSERT INTO request_logs` in `try/catch` + `console.error` ensures observability never causes a `500` after a successful LLM completion.
- **Interview questions it answers:**
  1. *Why catch and log errors in `logRequest` instead of throwing?* (Observability is secondary to availability—if the user already got a valid answer, a transient log failure shouldn't fail their request.)

---

### Analytics Dashboard

#### `dashboard/app.py` & `dashboard/requirements.txt`
- **What they do:** Connects to Neon Postgres using `DATABASE_URL` from `.env`, queries `request_logs` joined with `api_keys`, and renders 4 KPI metric tiles, daily request trends, cost by key, provider/status breakdowns, and the latest 50 requests in Streamlit.
- **Why they exist:** Gives immediate visual proof of cost savings from caching, provider fallbacks, and rate-limited traffic.
- **Key lines to understand:**
  - `@st.cache_data(ttl=15)` avoids hammering Postgres on every Streamlit widget rerun.
  - `connect_db` includes a DoH `hostaddr` fallback if local OS DNS fails to resolve the Neon host.
- **Interview questions it answers:**
  1. *How does the dashboard stay decoupled from the Express server?* (Both talk to the shared Neon Postgres database, so the dashboard works even when inspecting historical logs or deployed separately.)

---

## Follow One Request Through the Code

Suppose a client sends `POST /v1/chat/completions` with `Authorization: Bearer gw_abc...`, `temperature: 0`, and `"messages": [{"role": "user", "content": "Hi"}]`:

1. **`src/server.js`** receives the HTTP request, parses JSON with `express.json()`, and routes `/v1/chat/completions` to `src/routes/chat.js`.
2. **`startTimer`** in `src/routes/chat.js` records `req.requestStartTime = Date.now()`.
3. **`src/middleware/auth.js`** extracts `gw_abc...`, computes its SHA-256 hash, queries `api_keys` via `src/db.js`, confirms `is_active` is `true`, and attaches `req.apiKey`.
4. **`src/middleware/rateLimit.js`** checks `windows[req.apiKey.id]`. If `count < rate_limit_per_min`, it increments `count` and calls `next()` (otherwise it logs `'rate_limited'` and returns `429` with `Retry-After`).
5. **`validateChatBody`** in `src/routes/chat.js` verifies `messages` is a non-empty array of valid `{ role, content }` objects.
6. **`src/services/cache.js`** sees `temperature === 0`, hashes `{ model, messages, temperature, max_tokens }`, and checks `response_cache` for a non-expired row.
   - **If cache hit:** `chat.js` clones the response with `cache_hit: true`, `attempts: 0`, `cost_usd: 0`, updates `latency_ms`, logs the hit via `logger.js`, and returns `200`.
   - **If cache miss:** `chat.js` calls `routeChat()` in `src/services/router.js`.
7. **`src/services/router.js`** tries `groq.js` first (up to 3 attempts on `429`/`5xx`/timeout, with 500 ms -> 1000 ms + jitter backoff). If Groq fails, it falls back to `gemini.js` (converting OpenAI messages to Gemini `systemInstruction` + `contents`), and finally `mock.js`.
8. **`src/routes/chat.js`** receives `{ result, provider, attempts }`, calls `calculateCost()` in `src/services/logger.js` using the cached `model_pricing` table, saves the response to `response_cache` via `cache.js`, writes a row to `request_logs` via `logRequest()`, and returns the OpenAI-compatible JSON response with `x_gateway`.
9. **`dashboard/app.py`** reads that newly inserted `request_logs` row from Neon on its next refresh and updates the metrics, charts, and recent-requests table.
