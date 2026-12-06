// Creates and exports the PostgreSQL connection pool and a simple query helper.
// Every database-backed step (auth, cache, logger, admin, health) shares this pool.

const dns = require('dns');
const net = require('net');
const { Pool } = require('pg');
const config = require('./config');

// Prefer IPv4 first when resolving Neon hostnames on networks with flaky IPv6 DNS.
dns.setDefaultResultOrder('ipv4first');

const fallbackResolver = new dns.Resolver();
fallbackResolver.setServers(['8.8.8.8', '1.1.1.1']);

// If the local OS DNS resolver refuses or drops Neon hostnames, fall back to public DNS.
function lookupWithFallback(hostname, options, callback) {
  let opts = options;
  let cb = callback;
  if (typeof opts === 'function') {
    cb = opts;
    opts = {};
  }

  dns.lookup(hostname, opts, (err, address, family) => {
    if (!err) {
      return cb(null, address, family);
    }

    fallbackResolver.resolve4(hostname, (resolveErr, addresses) => {
      if (resolveErr || !addresses || addresses.length === 0) {
        return cb(err);
      }
      if (opts && opts.all) {
        return cb(null, addresses.map((addr) => ({ address: addr, family: 4 })));
      }
      return cb(null, addresses[0], 4);
    });
  });
}

// Neon requires SSL; rejectUnauthorized: false avoids certificate chain issues on hosted runners.
// Passing a custom socket factory lets pg use lookupWithFallback while keeping TLS SNI intact.
const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: { rejectUnauthorized: false },
  stream: () => {
    const socket = new net.Socket();
    const originalConnect = socket.connect.bind(socket);
    socket.connect = (port, host, cb) =>
      originalConnect({ port, host, lookup: lookupWithFallback }, cb);
    return socket;
  },
});

async function query(text, params) {
  return pool.query(text, params);
}

module.exports = { pool, query };
