-- The rate limiter used to append a row per request and count them back with
-- count(*) on every call: two statements and a growing scan on the path of every
-- limited request. One row per key per window is a single atomic upsert, and the
-- count is the row itself. The old table stays: the sign-in guard still writes a
-- row per failure, which is the audit trail it wants.
CREATE TABLE IF NOT EXISTS "rate_limit_counters" (
  "key"          text        NOT NULL,
  "window_start" timestamptz NOT NULL,
  "count"        integer     NOT NULL DEFAULT 0,
  CONSTRAINT "rate_limit_counters_pkey" PRIMARY KEY ("key", "window_start")
);
