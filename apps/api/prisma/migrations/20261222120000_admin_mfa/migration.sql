-- A second factor for the desk.
--
-- The seed has to be readable to check a code, so it is stored sealed
-- (AES-256-GCM, key from the environment) rather than hashed. Recovery codes are
-- hashes: they are checked, never read back. Every column is additive and
-- nullable, so an older build keeps working against this schema.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "mfa_secret" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "mfa_enabled_at" TIMESTAMPTZ(6);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "mfa_recovery_codes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "mfa_last_step" INTEGER;
