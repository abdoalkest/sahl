-- One row per key rather than one per (key, window).
--
-- A fixed window that starts on the clock lets a caller send the limit at the
-- end of one window and the limit again at the start of the next, and it makes
-- the reset time jump to a boundary the caller did not ask for. The row keeps
-- its own start instead: the window begins at the first hit and lasts from
-- there, which is what the limiter has always reported, and the table holds one
-- row per key instead of one per key per window.
--
-- The counters are transient by nature, so the rows written under the old shape
-- are cleared rather than merged.
DELETE FROM "rate_limit_counters";
ALTER TABLE "rate_limit_counters" DROP CONSTRAINT IF EXISTS "rate_limit_counters_pkey";
ALTER TABLE "rate_limit_counters" ADD CONSTRAINT "rate_limit_counters_pkey" PRIMARY KEY ("key");
