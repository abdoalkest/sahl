-- A suspension says why. The reason is what the person reads when they open the
-- app, and what an admin reads when he decides whether to bring the account back.
ALTER TABLE "users" ADD COLUMN "suspendedReason" TEXT;
