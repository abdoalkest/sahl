-- The replay window, written down instead of added by the API at runtime.
-- `ensure()` used to ALTER this column in on first use, which meant a fresh
-- database had the table without its expiry and nothing recorded the shape.
ALTER TABLE "idempotency_keys"
  ADD COLUMN IF NOT EXISTS "expires_at" timestamptz NOT NULL DEFAULT now() + interval '24 hours';
