-- Seeds initial model pricing rows (USD per 1M tokens) into model_pricing.
-- Model names are substituted from .env by setup.js; ON CONFLICT DO NOTHING keeps it idempotent.

INSERT INTO model_pricing (provider, model, input_per_1m, output_per_1m)
VALUES
  ('groq', '__GROQ_MODEL__', 0.17, 0.36),
  ('gemini', '__GEMINI_MODEL__', 0.30, 2.50),
  ('mock', 'mock-model', 0, 0)
ON CONFLICT (provider, model) DO NOTHING;
