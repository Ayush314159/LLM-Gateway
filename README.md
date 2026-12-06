# LLM Gateway

Calling LLM providers directly from application code scatters API keys across services, leaves you exposed to provider outages and rate spikes, repeats identical paid prompts, and gives no central visibility into token spend or latency. This project solves that with a lightweight Node.js + Express gateway that sits in front of Groq, Google Gemini, and a configurable mock provider—handling Bearer API key authentication, per-key rate limiting, deterministic response caching, exponential-backoff retries with provider fallback, and PostgreSQL cost/latency logging paired with a Streamlit analytics dashboard.

## Architecture

```mermaid
flowchart LR
    Client["Client App"] --> Auth["Auth Middleware (Bearer gw_...)"]
    Auth --> RateLimit["Rate Limiter (in-memory / min)"]
    RateLimit --> Cache["Response Cache (Postgres, temp=0)"]
    Cache -->|cache hit| Logger["Request Logger"]
    Cache -->|cache miss| Router["Router (3 retries + backoff)"]
    Router -->|primary| Groq["Groq Provider"]
    Router -->|fallback 1| Gemini["Gemini Provider"]
    Router -->|fallback 2| Mock["Mock Provider"]
    Groq --> Logger
    Gemini --> Logger
    Mock --> Logger
    Logger --> Postgres[("Neon PostgreSQL")]
    Postgres --> Dashboard["Streamlit Dashboard"]
    Logger --> Client
```

## Features

- **OpenAI-compatible API**: Drop-in `POST /v1/chat/completions` and `GET /v1/models` endpoints returning standard OpenAI response objects plus an `x_gateway` metadata block (`provider`, `cache_hit`, `attempts`, `latency_ms`, `cost_usd`).
- **API key management**: `gw_` + 32-hex keys stored as SHA-256 hashes in Postgres, managed via `POST /admin/keys`, `GET /admin/keys`, `PATCH /admin/keys/:id`, or `npm run key:create`.
- **Per-key rate limiting**: Fixed 1-minute sliding counter per API key returning HTTP `429` with `Retry-After` and logging `rate_limited` events.
- **Deterministic caching**: Caches `temperature: 0` completions in Postgres (`response_cache`) with configurable TTL (`CACHE_TTL_HOURS`), serving hits with `cost_usd: 0` and `attempts: 0`.
- **Retries and multi-provider fallback**: Up to 3 attempts per provider with exponential backoff (`500 ms`, `1000 ms`) + `0–100 ms` jitter on transient errors (`429`, `5xx`, timeouts, network errors), failing fast on `400`/`401`/`403`/`404` across `groq -> gemini -> mock`.
- **Cost & usage logging + dashboard**: Calculates USD cost from `model_pricing`, logs every outcome (`success`, `error`, `rate_limited`, cache hit) to `request_logs`, and visualizes metrics in Streamlit (`dashboard/app.py`).

## Setup Steps

### 1. Prerequisites
- Node.js 18+
- Python 3.10+
- A PostgreSQL database (e.g. Neon) and API keys for Groq and Google Gemini (AI Studio)

### 2. Install dependencies and configure `.env`
```bash
npm install
cp .env.example .env
```
Fill in `.env`:
- `PORT` (default `3000`)
- `DATABASE_URL` (Neon Postgres connection string with `?sslmode=require`)
- `ADMIN_TOKEN` (a long random secret for `/admin/keys`)
- `GROQ_API_KEY` and `GROQ_MODEL` (e.g. `openai/gpt-oss-20b`)
- `GEMINI_API_KEY` and `GEMINI_MODEL` (e.g. `gemini-3.5-flash-lite`)
- `MOCK_FAILURE_RATE` (`0` to `1`)
- `CACHE_TTL_HOURS` (`24`)

### 3. Initialize the database and create an API key
```bash
npm run db:setup
npm run key:create -- --name my-app --limit 20
```
Save the printed `gw_...` key—it is hashed with SHA-256 before storage and cannot be retrieved again.

### 4. Start the gateway server
```bash
npm start
```

### 5. Run the Streamlit dashboard
```bash
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r dashboard/requirements.txt
streamlit run dashboard/app.py
```

## API Examples (`curl`)

### Health check
```bash
curl http://localhost:3000/health
```

### Create, list, and update API keys (Admin)
```bash
curl -X POST http://localhost:3000/admin/keys \
  -H "Content-Type: application/json" \
  -H "X-Admin-Token: $ADMIN_TOKEN" \
  -d '{"name":"demo-app","rate_limit_per_min":20}'

curl http://localhost:3000/admin/keys \
  -H "X-Admin-Token: $ADMIN_TOKEN"

curl -X PATCH http://localhost:3000/admin/keys/1 \
  -H "Content-Type: application/json" \
  -H "X-Admin-Token: $ADMIN_TOKEN" \
  -d '{"is_active":false,"rate_limit_per_min":50}'
```

### List models and send a chat completion
```bash
curl http://localhost:3000/v1/models \
  -H "Authorization: Bearer gw_your_key_here"

curl -X POST http://localhost:3000/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer gw_your_key_here" \
  -d '{
    "messages": [{"role": "user", "content": "Explain caching in one sentence."}],
    "temperature": 0,
    "max_tokens": 128
  }'
```

## Measured Results

All numbers below were measured against the running gateway backed by Neon Postgres, Groq (`openai/gpt-oss-20b`), Gemini (`gemini-3.5-flash-lite`), and the mock provider using `scripts/loadTest.js` and `curl`/`fetch`.

| Benchmark | Setup | Measured Result |
| --- | --- | --- |
| **1. Cache Miss vs Cache Hit** | `--n 20` unique prompts vs `--n 20 --same` (`temperature: 0`) | **Misses:** Avg `1133.5 ms`, P95 `1331 ms`, Max `1463 ms` (0 hits)<br>**Hits:** Avg `519.0 ms`, P95 `615 ms`, Max `1287 ms` (19/20 hits; 1st request was the cold miss) — **2.18x faster avg** |
| **2. Retry & Fallback Resilience** | `MOCK_FAILURE_RATE=0.5`, `N=20` unique requests | **Mock alone, no retries (`attempts=1`):** `12/20` (`60%` success, 8 `502`s)<br>**Mock with retries (`attempts=3`):** `18/20` (`90%` success, 2 `502`s)<br>**Mock + retries + fallback (`mock -> groq -> gemini`):** `20/20` (`100%` success; 16 `mock`, 4 `groq`) |
| **3. Gateway Latency Overhead** | Average of 10 sequential calls (`200` OK, `attempts=1`) | **Direct Groq:** `536.7 ms` avg<br>**Through Gateway:** `905.1 ms` avg<br>**Added overhead:** `+368.4 ms` (remote Neon auth lookup + request logging) |
| **4. Rate-Limit Enforcement** | 30 requests against a key with `rate_limit_per_min: 20` | **`20` HTTP `200`** responses, **`10` HTTP `429`** responses (exact `20/10` split) |

## Known Limitations

- **In-memory rate limiter**: Counters live in a single Node.js process object (`windows[keyId]`), so they reset when the server restarts and are not shared across multiple gateway replicas.
- **No streaming (`stream: true`)**: Responses are buffered as a single JSON payload before caching, logging, and returning to the client.
- **Remote DB round-trip per uncached/logged request**: Auth lookup and Postgres logging add ~368 ms when connecting over the internet to serverless Neon (versus a co-located database or in-memory key cache).

## Future Work

- Redis-backed distributed rate limiting and hot-key caching across multiple server instances
- Server-Sent Events (SSE) streaming support with post-stream token accounting
- Per-key monthly USD spend budgets and a `/v1/usage` summary endpoint
