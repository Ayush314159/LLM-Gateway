# Streamlit analytics dashboard for the LLM Gateway.
# Connects directly to Neon Postgres to visualize usage, cost, latency, and cache performance from request_logs.

import json
import os
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

import pandas as pd
import psycopg2
import streamlit as st
from dotenv import load_dotenv

# Load DATABASE_URL from the repository root .env file when running locally.
ROOT_ENV = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(ROOT_ENV)

st.set_page_config(page_title="LLM Gateway Dashboard", layout="wide")
st.title("LLM Gateway Analytics")


def resolve_ipv4_via_doh(hostname: str) -> str | None:
    """Fallback A-record lookup using Google Public DoH when local OS DNS fails."""
    url = f"https://dns.google/resolve?name={hostname}&type=A"
    with urllib.request.urlopen(url, timeout=5) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    for answer in data.get("Answer", []):
        if answer.get("type") == 1 and answer.get("data"):
            return answer["data"]
    return None


def connect_db(database_url: str):
    try:
        return psycopg2.connect(database_url)
    except psycopg2.OperationalError as exc:
        if "could not translate host name" not in str(exc):
            raise
        hostname = urlparse(database_url).hostname
        ip = resolve_ipv4_via_doh(hostname) if hostname else None
        if not ip:
            raise
        # Pass hostaddr so libpq connects to the resolved IP while keeping host for TLS SNI.
        return psycopg2.connect(database_url, hostaddr=ip)


@st.cache_data(ttl=15)
def load_logs():
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise RuntimeError("DATABASE_URL is not set in environment or root .env")

    conn = connect_db(database_url)
    try:
        query = """
            SELECT
                r.id,
                r.created_at,
                COALESCE(k.name, 'unknown') AS api_key_name,
                COALESCE(r.provider, 'none') AS provider,
                COALESCE(r.model, 'none') AS model,
                r.status,
                r.prompt_tokens,
                r.completion_tokens,
                r.cost_usd::float AS cost_usd,
                r.latency_ms,
                r.cache_hit,
                r.attempts,
                r.error_message
            FROM request_logs r
            LEFT JOIN api_keys k ON k.id = r.api_key_id
            ORDER BY r.created_at DESC, r.id DESC
        """
        with conn.cursor() as cur:
            cur.execute(query)
            columns = [desc[0] for desc in cur.description]
            rows = cur.fetchall()
        df = pd.DataFrame(rows, columns=columns)
    finally:
        conn.close()

    return df


try:
    df = load_logs()
except Exception as exc:
    st.error(f"Could not load request logs from Postgres: {exc}")
    st.stop()

if df.empty:
    st.info("No requests logged yet. Send some requests to POST /v1/chat/completions to populate metrics.")
    st.stop()

df["created_at"] = pd.to_datetime(df["created_at"])

# Top-level summary tiles
total_requests = len(df)
total_cost = df["cost_usd"].sum()
avg_latency = df["latency_ms"].dropna().mean() if not df["latency_ms"].dropna().empty else 0.0
cache_hit_rate = (df["cache_hit"].sum() / total_requests) * 100.0

col1, col2, col3, col4 = st.columns(4)
col1.metric("Total Requests", f"{total_requests:,}")
col2.metric("Total Cost (USD)", f"${total_cost:.6f}")
col3.metric("Avg Latency", f"{avg_latency:.1f} ms")
col4.metric("Cache Hit Rate", f"{cache_hit_rate:.1f}%")

st.divider()

left_col, right_col = st.columns(2)

with left_col:
    st.subheader("Requests per Day")
    daily = (
        df.assign(day=df["created_at"].dt.date)
        .groupby("day")
        .size()
        .rename("requests")
    )
    st.line_chart(daily)

with right_col:
    st.subheader("Cost by API Key (USD)")
    cost_by_key = df.groupby("api_key_name")["cost_usd"].sum().sort_values(ascending=False)
    st.bar_chart(cost_by_key)

left_col2, right_col2 = st.columns(2)

with left_col2:
    st.subheader("Requests by Provider")
    by_provider = df.groupby("provider").size().rename("requests").sort_values(ascending=False)
    st.bar_chart(by_provider)

with right_col2:
    st.subheader("Status Breakdown")
    by_status = df.groupby("status").size().rename("requests").sort_values(ascending=False)
    st.bar_chart(by_status)

st.subheader("Last 50 Requests")
recent = df.head(50)
st.dataframe(recent, width="stretch")
