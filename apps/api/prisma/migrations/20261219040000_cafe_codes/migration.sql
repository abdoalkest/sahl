-- Cafe codes: a student's code, the cafe's redemption, and the platform fee.
-- Simulation only; nothing here moves money.

CREATE TYPE "CafeCodeStatus" AS ENUM ('ISSUED', 'REDEEMED', 'EXPIRED', 'CANCELLED');

CREATE TABLE "cafe_codes" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "offerId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "status" "CafeCodeStatus" NOT NULL DEFAULT 'ISSUED',
    "issuedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "redeemedAt" TIMESTAMPTZ(6),
    "redeemedById" TEXT,
    "cancelledAt" TIMESTAMPTZ(6),
    "feeAmount" DECIMAL(10,2),
    "feeCurrency" TEXT NOT NULL DEFAULT 'EGP',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "cafe_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cafe_codes_code_key" ON "cafe_codes"("code");
CREATE INDEX "cafe_codes_studentId_status_idx" ON "cafe_codes"("studentId", "status");
CREATE INDEX "cafe_codes_offerId_status_idx" ON "cafe_codes"("offerId", "status");

ALTER TABLE "cafe_codes" ADD CONSTRAINT "cafe_codes_offerId_fkey"
  FOREIGN KEY ("offerId") REFERENCES "offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cafe_codes" ADD CONSTRAINT "cafe_codes_studentId_fkey"
  FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cafe_codes" ADD CONSTRAINT "cafe_codes_redeemedById_fkey"
  FOREIGN KEY ("redeemedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "platform_settings" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("key")
);
