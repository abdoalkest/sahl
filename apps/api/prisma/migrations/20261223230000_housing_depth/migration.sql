-- A housing listing that answers the questions a student actually asks: when it
-- can be moved into, how long the offer stands, how many people it holds, the
-- deposit, what the rent covers, who it is for, the house rules, the way out,
-- and the days the owner cannot show it.
ALTER TABLE "properties"
  ADD COLUMN IF NOT EXISTS "availableFrom" DATE,
  ADD COLUMN IF NOT EXISTS "availableUntil" DATE,
  ADD COLUMN IF NOT EXISTS "capacity" INTEGER,
  ADD COLUMN IF NOT EXISTS "deposit" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "billsIncluded" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "gender" TEXT NOT NULL DEFAULT 'ANY',
  ADD COLUMN IF NOT EXISTS "houseRules" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "cancellationPolicy" TEXT,
  ADD COLUMN IF NOT EXISTS "blockedDates" TIMESTAMP(6)[] NOT NULL DEFAULT ARRAY[]::TIMESTAMP(6)[];

CREATE TABLE IF NOT EXISTS "viewing_slots" (
  "id" TEXT PRIMARY KEY,
  "propertyId" TEXT NOT NULL REFERENCES "properties"("id") ON DELETE CASCADE,
  "startsAt" TIMESTAMP(6) NOT NULL,
  "endsAt" TIMESTAMP(6) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "createdAt" TIMESTAMP(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "viewing_slots_propertyId_startsAt_idx" ON "viewing_slots"("propertyId", "startsAt");

ALTER TABLE "housing_requests"
  ADD COLUMN IF NOT EXISTS "viewingSlotId" TEXT REFERENCES "viewing_slots"("id") ON DELETE SET NULL;
