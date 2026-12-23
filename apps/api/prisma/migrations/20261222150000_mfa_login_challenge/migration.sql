-- The desk's second factor moves onto the sign-in itself: a password that is
-- right buys a challenge, and only the code behind it buys a session.
CREATE TABLE IF NOT EXISTS "mfa_challenges" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "used_at" TIMESTAMPTZ(6),
  "ip_address" TEXT,
  "user_agent" TEXT,
  CONSTRAINT "mfa_challenges_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  ALTER TABLE "mfa_challenges"
    ADD CONSTRAINT "mfa_challenges_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "mfa_challenge_user_idx" ON "mfa_challenges" ("user_id", "used_at");
