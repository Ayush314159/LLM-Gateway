// Runs schema.sql and seed.sql against the Postgres database defined in .env.
// Invoked via `npm run db:setup` before starting the gateway server.

const fs = require('fs');
const path = require('path');
const config = require('../config');
const { pool } = require('../db');

async function main() {
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL is missing in .env');
  }
  if (!config.groqModel || !config.geminiModel) {
    throw new Error('GROQ_MODEL and GEMINI_MODEL must be set in .env');
  }

  const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  const rawSeedSql = fs.readFileSync(path.join(__dirname, 'seed.sql'), 'utf8');

  // Escape single quotes just in case a model name contains one, then substitute .env model IDs.
  const groqModel = config.groqModel.replace(/'/g, "''");
  const geminiModel = config.geminiModel.replace(/'/g, "''");
  const seedSql = rawSeedSql
    .replace(/__GROQ_MODEL__/g, groqModel)
    .replace(/__GEMINI_MODEL__/g, geminiModel);

  await pool.query(schemaSql);
  await pool.query(seedSql);
  console.log('Database schema and seed data applied successfully.');
}

main()
  .catch((err) => {
    console.error('Database setup failed:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
