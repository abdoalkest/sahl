-- A desk account that lost its phone waits out a cooling period before the
-- second factor can be cleared. Additive only: nothing existing is touched.
CREATE TABLE IF NOT EXISTS "mfa_recovery_requests" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "code_hash" TEXT NOT NULL,
  "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "available_at" TIMESTAMPTZ(6) NOT NULL,
  "used_at" TIMESTAMPTZ(6),
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "ip_address" TEXT,
  "user_agent" TEXT,
  CONSTRAINT "mfa_recovery_requests_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  ALTER TABLE "mfa_recovery_requests"
    ADD CONSTRAINT "mfa_recovery_requests_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "mfa_recovery_user_idx" ON "mfa_recovery_requests" ("user_id", "used_at");
