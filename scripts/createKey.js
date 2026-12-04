// CLI helper to create a gateway API key directly in Postgres and print it once.
// Run via `npm run key:create -- --name my-app --limit 20` during local setup or testing.

const { pool } = require('../db');
const { generateApiKey, hashApiKey } = require('../middleware/auth');

function parseArgs(argv) {
  let name = 'default-key';
  let limit = 20;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--name' && argv[i + 1]) {
      name = argv[i + 1];
      i += 1;
    } else if (arg === '--limit' && argv[i + 1]) {
      limit = Number(argv[i + 1]);
      i += 1;
    } else if (!arg.startsWith('--') && name === 'default-key') {
      name = arg;
    }
  }

  if (!Number.isInteger(limit) || limit <= 0) {
    throw new Error('--limit must be a positive integer');
  }
  return { name, limit };
}

async function main() {
  const { name, limit } = parseArgs(process.argv.slice(2));
  const plainKey = generateApiKey();
  const keyHash = hashApiKey(plainKey);

  const result = await pool.query(
    `INSERT INTO api_keys (name, key_hash, rate_limit_per_min)
     VALUES ($1, $2, $3)
     RETURNING id, name, rate_limit_per_min, created_at`,
    [name, keyHash, limit]
  );

  const row = result.rows[0];
  console.log('API key created (save it now, it cannot be retrieved again):');
  console.log(`  id: ${row.id}`);
  console.log(`  name: ${row.name}`);
  console.log(`  rate_limit_per_min: ${row.rate_limit_per_min}`);
  console.log(`  key: ${plainKey}`);
}

main()
  .catch((err) => {
    console.error('Failed to create API key:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
