// Lists the models supported by this gateway in OpenAI's /v1/models list format.
// Mounted at /v1/models behind Bearer key authentication.

const express = require('express');
const config = require('../config');
const auth = require('../middleware/auth');

const router = express.Router();

router.get('/', auth, (req, res) => {
  const created = Math.floor(Date.now() / 1000);
  const models = [
    { id: process.env.GROQ_MODEL || config.groqModel, object: 'model', created, owned_by: 'groq' },
    { id: process.env.GEMINI_MODEL || config.geminiModel, object: 'model', created, owned_by: 'google' },
    { id: 'mock-model', object: 'model', created, owned_by: 'mock' },
  ].filter((m) => Boolean(m.id));

  res.json({
    object: 'list',
    data: models,
  });
});

module.exports = router;
