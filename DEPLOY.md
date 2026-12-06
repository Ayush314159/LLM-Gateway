# Deployment Guide

This guide covers deploying the Node.js LLM Gateway on **Render** and running the **Streamlit dashboard** locally against the same Neon PostgreSQL database.

---

## 1. Prerequisites

- Your code pushed to a GitHub repository (never commit `.env`—verify `.gitignore` includes `.env`).
- A Neon PostgreSQL database with `npm run db:setup` already applied (or ready to run once `DATABASE_URL` is set).
- Valid `GROQ_API_KEY` and `GEMINI_API_KEY` values and a strong random `ADMIN_TOKEN`.

---

## 2. Deploy the Gateway API on Render

1. Sign in to [Render](https://dashboard.render.com/) and click **New + -> Web Service**.
2. Connect your GitHub repository containing this project.
3. Configure the service settings:
   - **Language / Runtime:** `Node`
   - **Branch:** `main`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free (or your preferred tier)
4. Under **Environment Variables**, add every key from `.env.example` (do **not** set `PORT` manually unless needed—Render injects `PORT` automatically, and `src/config.js` reads `process.env.PORT`):
   - `DATABASE_URL` = your Neon connection string (including `?sslmode=require`)
   - `ADMIN_TOKEN` = your long random admin secret
   - `GROQ_API_KEY` = your Groq API key
   - `GROQ_MODEL` = `openai/gpt-oss-20b` (or current Groq model ID)
   - `GEMINI_API_KEY` = your Google AI Studio API key
   - `GEMINI_MODEL` = `gemini-3.5-flash-lite` (or current Gemini model ID)
   - `MOCK_FAILURE_RATE` = `0`
   - `CACHE_TTL_HOURS` = `24`
5. Click **Create Web Service** and wait for the build and deploy to complete.

---

## 3. Verify the Live Deployment

Once Render shows the service as **Live** (for example at `https://your-gateway.onrender.com`):

1. Check `/health` (confirms Express and Neon Postgres connectivity):
   ```bash
   curl https://your-gateway.onrender.com/health
   ```
   Expected response:
   ```json
   {"status":"ok","database":"connected"}
   ```

2. Create an API key (if you haven't created one in Neon yet):
   ```bash
   curl -X POST https://your-gateway.onrender.com/admin/keys \
     -H "Content-Type: application/json" \
     -H "X-Admin-Token: YOUR_ADMIN_TOKEN" \
     -d '{"name":"prod-client","rate_limit_per_min":20}'
   ```

3. Send a test chat completion:
   ```bash
   curl -X POST https://your-gateway.onrender.com/v1/chat/completions \
     -H "Content-Type: application/json" \
     -H "Authorization: Bearer gw_YOUR_CREATED_KEY" \
     -d '{"messages":[{"role":"user","content":"Hello from Render!"}],"temperature":0,"max_tokens":128}'
   ```

> Note: Render free-tier web services spin down after inactivity; the first request after idle may take ~30–50 seconds to cold-start.

---

## 4. Run the Streamlit Dashboard Locally Against Neon

Because both the deployed gateway and the local dashboard read/write the same Neon database, you can monitor live production requests from your machine:

1. Ensure your local `.env` has the same `DATABASE_URL` as your Render service.
2. Activate the Python virtual environment and install dependencies (first time only):
   ```bash
   python -m venv .venv
   # Windows PowerShell:
   .venv\Scripts\Activate.ps1
   # macOS / Linux:
   source .venv/bin/activate

   pip install -r dashboard/requirements.txt
   ```
3. Launch the dashboard:
   ```bash
   streamlit run dashboard/app.py
   ```
4. Open the local URL printed by Streamlit (typically `http://localhost:8501`) to inspect total requests, total cost, average latency, cache hit rate, charts, and the last 50 requests.
