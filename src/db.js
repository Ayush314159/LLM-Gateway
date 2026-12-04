// Creates and exports the PostgreSQL connection pool and a simple query helper.
// Every database-backed step (auth, cache, logger, admin, health) shares this pool.

const dns = require('dns');
const { Pool } = require('pg');
const config = require('./config');

// Prefer IPv4 first when resolving Neon hostnames on networks with flaky IPv6 DNS.
dns.setDefaultResultOrder('ipv4first');

// Neon requires SSL; rejectUnauthorized: false avoids certificate chain issues on hosted runners.
const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: { rejectUnauthorized: false },
});

async function query(text, params) {
  try {
    return await pool.query(text, params);
  } catch (err) {
    // Retry once on transient DNS lookup hiccups when Neon's short-TTL DNS record refreshes.
    if (err && (err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN')) {
      return pool.query(text, params);
    }
    throw err;
  }
}

module.exports = { pool, query };
