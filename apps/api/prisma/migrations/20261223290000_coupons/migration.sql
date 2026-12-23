-- A coupon is a code the desk hands out: a percentage off, a ceiling on how many
-- times it can be used, and a date it stops working. Created only when missing,
-- so this file can run on every deploy (owner, 23 Dec 2026).
CREATE TABLE IF NOT EXISTS "coupons" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "percent" INTEGER NOT NULL,
  "maxUses" INTEGER,
  "usedCount" INTEGER NOT NULL DEFAULT 0,
  "minSubtotal" DECIMAL(12,2),
  "startsAt" TIMESTAMPTZ(6),
  "expiresAt" TIMESTAMPTZ(6),
  "active" BOOLEAN NOT NULL DEFAULT true,
  "note" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "coupons_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "coupons_code_key" ON "coupons"("code");
CREATE INDEX IF NOT EXISTS "coupons_active_expiresAt_idx" ON "coupons"("active", "expiresAt");
