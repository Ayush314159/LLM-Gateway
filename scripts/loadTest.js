// Sequential load-test and benchmark script for POST /v1/chat/completions.
// Usage: node scripts/loadTest.js --key gw_xxx --n 50 [--same] [--url http://localhost:3000]

const config = require('../src/config');

function parseArgs(argv) {
  let key = '';
  let n = 10;
  let same = false;
  let url = `http://localhost:${config.port}`;
  let maxTokens = 64;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--key' && argv[i + 1]) {
      key = argv[i + 1];
      i += 1;
    } else if (arg === '--n' && argv[i + 1]) {
      n = Number(argv[i + 1]);
      i += 1;
    } else if (arg === '--same') {
      same = true;
    } else if (arg === '--url' && argv[i + 1]) {
      url = argv[i + 1];
      i += 1;
    } else if (arg === '--max-tokens' && argv[i + 1]) {
      maxTokens = Number(argv[i + 1]);
      i += 1;
    }
  }

  if (!key) {
    throw new Error('Missing required --key gw_xxx argument');
  }
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error('--n must be a positive integer');
  }
  return { key, n, same, url: url.replace(/\/$/, ''), maxTokens };
}

function percentile(sortedValues, p) {
  if (sortedValues.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sortedValues.length) - 1;
  return sortedValues[Math.max(0, Math.min(sortedValues.length - 1, idx))];
}

async function main() {
  const { key, n, same, url, maxTokens } = parseArgs(process.argv.slice(2));
  const runTag = Date.now();
  const latencies = [];
  const providers = {};
  const statusCounts = {};
  let successes = 0;
  let failures = 0;
  let cacheHits = 0;

  for (let i = 0; i < n; i += 1) {
    // Use temperature: 0 in both modes so --same hits the cache after request 1
    // and unique prompts exercise cache misses on identical request parameters.
    const prompt = same
      ? `Load test identical prompt (${runTag}): reply with only OK.`
      : `Load test unique prompt #${i} (${runTag}-${Math.random()}): reply with only OK.`;

    const start = Date.now();
    try {
      const response = await fetch(`${url}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          messages: [{ role: 'user', content: prompt }],
          temperature: 0,
          max_tokens: maxTokens,
        }),
      });

      const elapsedMs = Date.now() - start;
      latencies.push(elapsedMs);
      statusCounts[response.status] = (statusCounts[response.status] || 0) + 1;

      const body = await response.json().catch(() => ({}));
      if (response.ok) {
        successes += 1;
        const gw = body.x_gateway || {};
        if (gw.cache_hit) cacheHits += 1;
        const provider = gw.provider || 'unknown';
        providers[provider] = (providers[provider] || 0) + 1;
      } else {
        failures += 1;
      }
    } catch (err) {
      const elapsedMs = Date.now() - start;
      latencies.push(elapsedMs);
      failures += 1;
      statusCounts.network_error = (statusCounts.network_error || 0) + 1;
    }
  }

  const sorted = [...latencies].sort((a, b) => a - b);
  const avg = latencies.length
    ? latencies.reduce((sum, v) => sum + v, 0) / latencies.length
    : 0;
  const p95 = percentile(sorted, 95);
  const max = sorted.length ? sorted[sorted.length - 1] : 0;

  console.log('Load Test Summary');
  console.log(`  Requests:   ${n} (${same ? 'same prompt' : 'unique prompts'})`);
  console.log(`  Successes:  ${successes}`);
  console.log(`  Failures:   ${failures}`);
  console.log(`  Cache hits: ${cacheHits}`);
  console.log(`  Avg (ms):   ${avg.toFixed(1)}`);
  console.log(`  P95 (ms):   ${p95}`);
  console.log(`  Max (ms):   ${max}`);
  console.log(`  Providers:  ${JSON.stringify(providers)}`);
  console.log(`  Statuses:   ${JSON.stringify(statusCounts)}`);
}

main().catch((err) => {
  console.error('Load test error:', err.message);
  process.exit(1);
});
