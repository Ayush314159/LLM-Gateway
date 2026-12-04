// Creates and exports the PostgreSQL connection pool and a simple query helper.
// Every database-backed step (auth, cache, logger, admin, health) shares this pool.

const { Pool } = require('pg');
const config = require('./config');

// Neon requires SSL; rejectUnauthorized: false avoids certificate chain issues on hosted runners.
const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: { rejectUnauthorized: false },
});

async function query(text, params) {
  return pool.query(text, params);
}

module.exports = { pool, query };
