-- Defines the 4 PostgreSQL tables used by the LLM Gateway.
-- Executed by src/db/setup.js to initialize or verify the Neon database schema.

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
