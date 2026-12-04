// Protects /admin/* endpoints by verifying the X-Admin-Token request header.
// Runs before admin route handlers so only the gateway operator can manage API keys.

const crypto = require('crypto');
const config = require('../config');

function adminAuth(req, res, next) {
  const expected = process.env.ADMIN_TOKEN || config.adminToken || '';
  const provided = req.headers['x-admin-token'];

  if (!expected || typeof provided !== 'string') {
    return res.status(401).json({
      error: { message: 'Missing or invalid X-Admin-Token', type: 'authentication_error' },
    });
  }

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');

  // timingSafeEqual prevents leaking token length/prefix via response timing differences.
  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return res.status(401).json({
      error: { message: 'Invalid X-Admin-Token', type: 'authentication_error' },
    });
  }

  return next();
}

module.exports = adminAuth;
