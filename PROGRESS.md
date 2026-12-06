# Progress

## Phase 1: Project setup
- [x] `git init`, `.gitignore`, `package.json` with scripts (`start`, `dev`, `db:setup`, `key:create`, `loadtest`)
- [x] Install `express`, `pg`, `dotenv` (and `nodemon` as a dev dependency)
- [x] Check `.env` (Section 3); create `.env.example`
- [x] `db.js`, `schema.sql`, `seed.sql`, `setup.js`; run `npm run db:setup`
- [x] `server.js` with `/health`

## Phase 2: First working gateway (Groq only)
- [x] `providers/groq.js`, `middleware/auth.js`, `middleware/adminAuth.js`, `routes/admin.js`, `scripts/createKey.js`
- [x] `routes/chat.js` calling Groq directly (router comes in phase 3)
- [x] `routes/models.js`

## Phase 3: Multiple providers, retry, fallback
- [ ] `providers/gemini.js`, `providers/mock.js`, `providers/index.js`, `config.js` fallback order
- [ ] `services/router.js`; chat route uses it; response includes `x_gateway.provider` and `attempts`

## Phase 4: Rate limit, cache, cost logging
- [ ] `middleware/rateLimit.js`, `services/cache.js`, `services/logger.js`, wired into the chat route

## Phase 5: Dashboard and measurements
- [x] `dashboard/app.py` + `requirements.txt`; run `streamlit run dashboard/app.py` and confirm it loads without errors
- [x] `scripts/loadTest.js`
- [x] Run and record (in `README.md`, real numbers only, never invented):
    1. cache miss vs cache hit latency (`--n 20` unique vs `--n 20 --same`)
    2. success rate with mock at `MOCK_FAILURE_RATE=0.5`: mock alone without retries (temporarily set attempts to 1) vs with retries + fallback
    3. latency the gateway adds: direct Groq call time vs the same call through the gateway (average of 10)
    4. rate-limit check: 30 requests against a limit of 20 → exactly 10 get 429

## Phase 6: Documentation and deploy prep
- [ ] `README.md`: one-paragraph problem statement, an architecture diagram (Mermaid flowchart of: client → auth → rate limit → cache → router → Groq/Gemini/mock → logger → Postgres → dashboard), features, setup steps, API examples with curl, the measured results table, known limitations (in-memory rate limiter, no streaming), future work
- [ ] `LEARNING.md`: a plain-language walkthrough for a backend beginner. For each file: what it does, why it exists, the key lines to understand, and 1–2 interview questions it answers. End with a "follow one request through the code" section.
- [ ] `DEPLOY.md`: step-by-step for the human to deploy on Render (web service, build `npm install`, start `npm start`, environment variables) and run the dashboard locally against Neon
- [ ] Final full run of every "Done when" check from phases 1–4; fix anything broken
- [ ] Final commit
