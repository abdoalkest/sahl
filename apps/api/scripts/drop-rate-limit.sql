-- Reverses the Postgres rate-limit counter (audit 1.3).
-- The table is additive: nothing else in the schema references it.
DROP INDEX IF EXISTS rate_limit_hits_key_hit_idx;
DROP TABLE IF EXISTS rate_limit_hits;
