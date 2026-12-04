# PROJECT_SPEC.md — LLM Gateway (build instructions for the Antigravity agent)

You are the only engineer on this project. Build the complete project described below, from an empty folder to a working, tested, documented gateway, with as little human interaction as possible.

Read this whole file before writing any code. Re-read it whenever you resume work.

---

## 0. How you must work (autonomy rules)

1. **Do not stop to ask for confirmation on routine steps.** Creating files, editing files, installing the allowed packages, running the server, running SQL against the project database, running test scripts, and making git commits are all pre-approved. Just do them.
2. **Make reasonable decisions yourself.** When something is unclear, pick the simplest option that fits this spec, write one line about it in `DECISIONS.md`, and continue.
3. **Only stop and ask the human when you truly cannot continue**, which means one of these:
   - a required value in `.env` is missing or invalid (API key, database URL)
   - a step needs the human's account (creating the Render deployment)
   - a command would delete or change anything **outside this project folder**
4. **Track progress in `PROGRESS.md`.** Keep the phase checklist from Section 8 there and tick items as you finish them. If you are interrupted or run out of quota, the next session starts by reading `PROJECT_SPEC.md` and `PROGRESS.md`, then continues from the first unticked item.
5. **Verify every phase yourself** by running the "Done when" checks in Section 8 (start the server, send `curl` requests, read the output). Fix failures before moving on. Don't mark a phase done without running its checks.
6. **Commit to git after each phase** with a clear message, e.g. `phase 3: retry and fallback`. Never commit `.env`.
7. **Safety limits, never break these:**
   - Never run `rm -rf` or any delete command outside this project folder.
   - Never print, log, or commit API keys. Read them only from `.env`.
   - Never use `sudo` and never change system settings.
   - Never push to a remote or deploy without the human doing that step.

---

## 1. What we are building

An **LLM Gateway**: a Node.js + Express server that apps call instead of calling LLM providers directly. For every request it:

1. checks the API key (401 if wrong)
2. checks the per-key rate limit (429 if over)
3. returns a cached answer if the identical request was answered before (temperature 0 only)
4. forwards the request to a provider, **retrying** on temporary errors and **falling back** to the next provider if one fails
5. logs tokens, cost, latency, cache hit and attempts to Postgres

A Streamlit dashboard shows usage, cost and latency from the logs.

**Who will read this code:** the project owner is a student who is new to backend and must explain every file in internship interviews. That means:

- **Simple, readable code beats clever code.** Short functions, clear names, no advanced patterns, no classes unless truly needed.
- **Every file starts with a 2–4 line comment** saying what the file does and where it fits in the request flow.
- **Comment the "why"** on anything non-obvious: retry waits, the cache-key choice, key hashing.

---

## 2. Tech stack: strict, do not add anything else

**Allowed:**

| Purpose | Use exactly this |
| --- | --- |
| Language | JavaScript, **CommonJS** (`require` / `module.exports`). No TypeScript. |
| Runtime | Node.js 18+ (use the built-in `fetch` and `crypto`) |
| Web framework | `express` |
| Postgres driver | `pg` (use a `Pool`, plain SQL, **no ORM**) |
| Config | `dotenv` |
| Database | PostgreSQL (hosted on Neon, connection string in `.env`) |
| Dashboard | Python 3.10+, `streamlit`, `psycopg2-binary`, `pandas` |
| Testing | `curl` commands + a plain Node script (`scripts/loadTest.js`) |
| Dev convenience | `nodemon` as a devDependency only (optional) |

**Forbidden:** TypeScript, Docker, Redis, any ORM (Prisma, Sequelize, Knex), testing frameworks (Jest, Mocha, Supertest), `axios`, `express-rate-limit` or other rate-limit libraries, LangChain, React or any frontend framework, microservices, message queues. If you think you need something not in the allowed list, don't add it: write it in plain JavaScript instead and note it in `DECISIONS.md`.

---

## 3. Environment and setup

The human will have done these before starting you:

- installed Node.js 18+, Python 3.10+, and git
- created a free Postgres database on Neon
- created free API keys for Groq and Google Gemini (AI Studio)
- created a `.env` file in the project root (template below)

**First thing you do:** check `.env` exists and every variable below is filled. If not, create `.env.example` and stop with one message listing what's missing. That is the only setup question you may ask.

`.env.example` (create this file with empty values):

```
PORT=3000
DATABASE_URL=            # Neon connection string, includes ?sslmode=require
ADMIN_TOKEN=             # any long random string, protects /admin routes
GROQ_API_KEY=
GROQ_MODEL=              # a current Groq chat model id, e.g. from console.groq.com/docs/models
GEMINI_API_KEY=
GEMINI_MODEL=            # a current Gemini model id, e.g. from ai.google.dev/gemini-api/docs/models
MOCK_FAILURE_RATE=0      # 0 to 1, chance the mock provider fails
CACHE_TTL_HOURS=24
```

If a model ID in `.env` stops working (the provider returns "model not found"), look up a current model ID in that provider's docs, write it in `DECISIONS.md`, and ask the human to update `.env`.

`pg` with Neon: create the pool with `connectionString: process.env.DATABASE_URL` and `ssl: { rejectUnauthorized: false }`.

---

## 4. Folder structure: create exactly this

```
llm-gateway/
├── src/
│   ├── server.js            # creates Express app, mounts middleware + routes, starts listening
│   ├── db.js                # pg Pool, exports query()
│   ├── config.js            # reads .env, exports settings + the provider fallback order
│   ├── middleware/
│   │   ├── auth.js          # checks Bearer key against api_keys (hashed)
│   │   ├── rateLimit.js     # in-memory requests-per-minute per key
│   │   └── adminAuth.js     # checks X-Admin-Token header
│   ├── routes/
│   │   ├── chat.js          # POST /v1/chat/completions
│   │   ├── models.js        # GET /v1/models
│   │   └── admin.js         # POST/GET/PATCH /admin/keys
│   ├── providers/
│   │   ├── groq.js          # calls Groq (OpenAI-compatible API)
│   │   ├── gemini.js        # calls Gemini native API, converts formats both ways
│   │   ├── mock.js          # fake provider, fails at MOCK_FAILURE_RATE
│   │   └── index.js         # exports { groq, gemini, mock }
│   ├── services/
│   │   ├── router.js        # retry + fallback across providers
│   │   ├── cache.js         # cache key, get, save
│   │   └── logger.js        # cost calculation + insert into request_logs
│   └── db/
│       ├── schema.sql
│       ├── seed.sql         # model_pricing rows
│       └── setup.js         # runs schema.sql + seed.sql against DATABASE_URL
├── scripts/
│   ├── createKey.js         # creates an API key from the command line, prints it once
│   └── loadTest.js          # sends N requests, prints average/p95/max latency
├── dashboard/
│   ├── app.py
│   └── requirements.txt
├── .env.example
├── .gitignore               # node_modules, .env, __pycache__, .venv
├── package.json             # scripts: start, dev, db:setup, key:create, loadtest
├── PROGRESS.md
├── DECISIONS.md
├── LEARNING.md
├── DEPLOY.md
└── README.md
```

---

## 5. Database schema (`src/db/schema.sql`)

Use `CREATE TABLE IF NOT EXISTS` so `setup.js` can be run more than once.

```sql
CREATE TABLE IF NOT EXISTS api_keys (
  id                 SERIAL PRIMARY KEY,
  name               TEXT NOT NULL,
  key_hash           TEXT UNIQUE NOT NULL,
  rate_limit_per_min INT DEFAULT 20,
  is_active          BOOLEAN DEFAULT TRUE,
  created_at         TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS model_pricing (
  provider      TEXT NOT NULL,
  model         TEXT NOT NULL,
  input_per_1m  NUMERIC NOT NULL,
  output_per_1m NUMERIC NOT NULL,
  PRIMARY KEY (provider, model)
);

CREATE TABLE IF NOT EXISTS request_logs (
  id                SERIAL PRIMARY KEY,
  api_key_id        INT REFERENCES api_keys(id),
  provider          TEXT,
  model             TEXT,
  status            TEXT,          -- 'success' | 'error' | 'rate_limited'
  prompt_tokens     INT DEFAULT 0,
  completion_tokens INT DEFAULT 0,
  cost_usd          NUMERIC DEFAULT 0,
  latency_ms        INT,
  cache_hit         BOOLEAN DEFAULT FALSE,
  attempts          INT DEFAULT 0,
  error_message     TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS response_cache (
  cache_key  TEXT PRIMARY KEY,
  response   JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
```

`seed.sql`: insert one `model_pricing` row each for the Groq model, the Gemini model, and `('mock','mock-model',0,0)`. Use `ON CONFLICT DO NOTHING`. Take prices from the providers' pricing pages. If you can't confirm a price, insert a clearly labelled placeholder and note it in `DECISIONS.md`. (`setup.js` should substitute the model IDs from `.env` into the seed, or build the inserts in JS.)

---

## 6. API specification

All responses are JSON. Use one error shape everywhere: `{ "error": { "message": "...", "type": "..." } }`.

| Method | Path | Auth | Behaviour |
| --- | --- | --- | --- |
| GET | `/health` | none | `{ "status": "ok" }` plus a DB check (`SELECT 1`) |
| POST | `/v1/chat/completions` | Bearer key | Main endpoint (Section 7) |
| GET | `/v1/models` | Bearer key | Lists supported models in OpenAI list format |
| POST | `/admin/keys` | `X-Admin-Token` | Body `{ name, rate_limit_per_min? }` → creates a key, returns the plain key **once** |
| GET | `/admin/keys` | `X-Admin-Token` | Lists id, name, limit, is_active, created_at (never hashes) |
| PATCH | `/admin/keys/:id` | `X-Admin-Token` | Body may contain `is_active`, `rate_limit_per_min` |

**Request body for chat** (OpenAI format):

```json
{ "model": "<optional>", "messages": [{ "role": "user", "content": "Hi" }], "temperature": 0, "max_tokens": 256 }
```

- Validate: `messages` must be a non-empty array of `{role, content}` with role in `system|user|assistant`. Otherwise return 400.
- `model` is optional. The gateway always follows the fallback order in `config.js` (Groq → Gemini → mock). If `model` names one of the configured models, start with that provider.

**Response for chat:** OpenAI chat-completion shape (`id`, `object: "chat.completion"`, `created`, `model`, `choices[0].message`, `usage { prompt_tokens, completion_tokens, total_tokens }`), plus:

```json
"x_gateway": { "provider": "groq", "cache_hit": false, "attempts": 1, "latency_ms": 412, "cost_usd": 0.000021 }
```

**Status codes:** 200 OK · 400 bad body · 401 missing/invalid/inactive key · 429 rate limited (add a `Retry-After` header in seconds) · 502 all providers failed.

---

## 7. Behaviour details

**API keys (`auth.js`, `scripts/createKey.js`, admin route)**
- Format: `gw_` + 32 random hex characters (`crypto.randomBytes(16).toString('hex')`).
- Store only `sha256(key)` in `key_hash`. On each request, hash the incoming key and look it up. Reject if it isn't found or `is_active` is false.
- Attach `req.apiKey = { id, name, rate_limit_per_min }` for later steps.

**Rate limit (`rateLimit.js`)**
- Fixed one-minute window held in a JS object: `{ [keyId]: { windowStart, count } }`.
- If `count >= rate_limit_per_min`, return 429 and insert a `request_logs` row with `status='rate_limited'`.
- Add a comment explaining the known limitation: it resets on restart and doesn't work across multiple servers.

**Cache (`cache.js`)**
- Only when `temperature === 0` (treat a missing temperature as **not** cacheable).
- `cache_key = sha256(JSON.stringify({ model, messages, temperature, max_tokens }))`.
- Read: return the row only if `expires_at > NOW()`. On a hit, return the stored response with `x_gateway.cache_hit = true`, `cost_usd = 0`, `attempts = 0`.
- Save after a successful provider call, with `expires_at = NOW() + CACHE_TTL_HOURS`. Use `ON CONFLICT (cache_key) DO UPDATE`.

**Providers (`providers/*.js`)**: each exports `async function chat({ messages, temperature, max_tokens })`, which returns `{ text, prompt_tokens, completion_tokens, model }` or throws an error object with `status` (an HTTP code, or `'timeout'`).
- Use `fetch` with a 20-second timeout (`AbortController`).
- `groq.js`: POST `https://api.groq.com/openai/v1/chat/completions` (OpenAI-compatible).
- `gemini.js`: call the native `generateContent` endpoint. Convert OpenAI messages into Gemini format: `system` becomes `systemInstruction`, `assistant` becomes role `model`, and `content` goes into `parts: [{ text }]`. Read token counts from `usageMetadata`. Comment the conversion clearly; it's an interview talking point.
- `mock.js`: waits 100–300 ms. With probability `MOCK_FAILURE_RATE` it throws `{ status: 503 }`. Otherwise it returns a canned text with fake token counts. Read the env value on every call, so changing `.env` plus a restart changes the behaviour.

**Router (`services/router.js`)**
- For each provider in the fallback order: try up to **3 attempts** (1 + 2 retries).
- **Retry only** on 429, any 5xx, network errors, and timeouts. **Don't retry** on 400/401/403/404: move straight to the next provider.
- Wait before a retry: 500 ms, then 1000 ms (exponential backoff), plus 0–100 ms random jitter. Comment why.
- Count total attempts across all providers. Return `{ result, provider, attempts }`, or throw an "all providers failed" error with the last error message.

**Logger (`services/logger.js`)**
- `cost_usd = prompt_tokens / 1e6 * input_per_1m + completion_tokens / 1e6 * output_per_1m`, using `model_pricing` (cache the pricing rows in memory at startup).
- Insert one `request_logs` row for **every** request outcome: success, error, rate_limited, cache hit.
- A logging failure must never break the user's response: catch it and `console.error` it.

**Chat route flow (`routes/chat.js`)**: auth → rateLimit → validate → cache check → router → save cache → log → respond. Measure `latency_ms` from the start of the handler.

**Dashboard (`dashboard/app.py`)**
- Reads `DATABASE_URL` from the root `.env` (use `os.environ` and a tiny `.env` reader, or `python-dotenv` if you add it to requirements; `python-dotenv` is allowed).
- Shows: total requests, total cost, average latency, cache hit rate (4 metric tiles); requests per day (line chart); cost by API key name (bar chart); requests by provider (bar chart); status breakdown; the last 50 requests (table).
- Use Streamlit's built-in charts (`st.line_chart`, `st.bar_chart`, `st.metric`, `st.dataframe`). No plotting libraries.

**Load test (`scripts/loadTest.js`)**
- `node scripts/loadTest.js --key gw_xxx --n 50 --same` sends N sequential requests (with `--same`, an identical prompt at temperature 0 to exercise the cache). Without `--same`, the prompts are unique.
- Prints count, successes, failures, average, p95 and max latency, the number of cache hits, and the providers used.

---

## 8. Build phases (copy this checklist into PROGRESS.md)

Work in order. Finish and verify each phase before starting the next.

### Phase 1: Project setup
- [ ] `git init`, `.gitignore`, `package.json` with scripts (`start`, `dev`, `db:setup`, `key:create`, `loadtest`)
- [ ] Install `express`, `pg`, `dotenv` (and `nodemon` as a dev dependency)
- [ ] Check `.env` (Section 3); create `.env.example`
- [ ] `db.js`, `schema.sql`, `seed.sql`, `setup.js`; run `npm run db:setup`
- [ ] `server.js` with `/health`

**Done when:** `curl localhost:3000/health` returns `{"status":"ok",...}` and all 4 tables exist in Neon.

### Phase 2: First working gateway (Groq only)
- [ ] `providers/groq.js`, `middleware/auth.js`, `middleware/adminAuth.js`, `routes/admin.js`, `scripts/createKey.js`
- [ ] `routes/chat.js` calling Groq directly (router comes in phase 3)
- [ ] `routes/models.js`

**Done when:**
- `POST /admin/keys` with the admin token returns a `gw_...` key
- a chat request with that key returns a real Groq answer
- no key → 401; wrong key → 401; empty `messages` → 400

### Phase 3: Multiple providers, retry, fallback
- [ ] `providers/gemini.js`, `providers/mock.js`, `providers/index.js`, `config.js` fallback order
- [ ] `services/router.js`; chat route uses it; response includes `x_gateway.provider` and `attempts`

**Done when:**
- a normal request is served by Groq with `attempts: 1`
- with `GROQ_API_KEY` deliberately broken (temporarily, in a copy of the config or by env override), the request is served by Gemini
- with only mock enabled and `MOCK_FAILURE_RATE=1`, the response is 502 after 3 attempts
- with `MOCK_FAILURE_RATE=0.5`, most mock requests succeed after retries

Restore the real config afterwards.

### Phase 4: Rate limit, cache, cost logging
- [ ] `middleware/rateLimit.js`, `services/cache.js`, `services/logger.js`, wired into the chat route

**Done when:**
- with a key limited to 5/min, the 6th request within a minute returns 429 with `Retry-After`
- the same temperature-0 request twice → the second has `cache_hit: true` and is clearly faster
- every request above has a row in `request_logs` with the correct status and a non-zero cost for real providers

### Phase 5: Dashboard and measurements
- [ ] `dashboard/app.py` + `requirements.txt`; run `streamlit run dashboard/app.py` and confirm it loads without errors
- [ ] `scripts/loadTest.js`
- [ ] Run and record (in `README.md`, real numbers only, never invented):
    1. cache miss vs cache hit latency (`--n 20` unique vs `--n 20 --same`)
    2. success rate with mock at `MOCK_FAILURE_RATE=0.5`: mock alone without retries (temporarily set attempts to 1) vs with retries + fallback
    3. latency the gateway adds: direct Groq call time vs the same call through the gateway (average of 10)
    4. rate-limit check: 30 requests against a limit of 20 → exactly 10 get 429

**Done when:** the dashboard shows data from the tests and all 4 measurements are in the README.

### Phase 6: Documentation and deploy prep
- [ ] `README.md`: one-paragraph problem statement, an architecture diagram (Mermaid flowchart of: client → auth → rate limit → cache → router → Groq/Gemini/mock → logger → Postgres → dashboard), features, setup steps, API examples with curl, the measured results table, known limitations (in-memory rate limiter, no streaming), future work
- [ ] `LEARNING.md`: a plain-language walkthrough for a backend beginner. For each file: what it does, why it exists, the key lines to understand, and 1–2 interview questions it answers. End with a "follow one request through the code" section.
- [ ] `DEPLOY.md`: step-by-step for the human to deploy on Render (web service, build `npm install`, start `npm start`, environment variables) and run the dashboard locally against Neon
- [ ] Final full run of every "Done when" check from phases 1–4; fix anything broken
- [ ] Final commit

**Done when:** a fresh reader can clone, fill `.env`, run `npm run db:setup && npm start`, and follow the README. Then stop and send the human one summary message: what was built, the measured numbers, and the steps left for them (deploy via `DEPLOY.md`, record the demo).

---

## 9. Out of scope (do not build)

Streaming, per-key budgets, a usage endpoint, user login, any web frontend other than the Streamlit dashboard, Docker, Redis, CI pipelines, automated test frameworks. If every phase is complete and verified, you may add a `/v1/usage` endpoint (the key's own totals from `request_logs`) as the only extra feature.
