-- A password change or a suspension has to end the sessions that came before
-- it, including a cookie someone left open on another device. The account
-- carries a generation number; a session remembers the one it was made with
-- (owner, 23 Dec 2026).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "sessionVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "user_sessions" ADD COLUMN IF NOT EXISTS "sessionVersion" INTEGER NOT NULL DEFAULT 0;
