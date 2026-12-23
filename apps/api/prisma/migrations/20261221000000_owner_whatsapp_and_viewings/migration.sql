-- The owner's own number, shown only when the owner turned it on. It is separate
-- from the number collected during verification, which stays private.
ALTER TABLE "property_owner_profiles" ADD COLUMN "contactWhatsapp" TEXT;
ALTER TABLE "property_owner_profiles" ADD COLUMN "whatsappVisible" BOOLEAN NOT NULL DEFAULT false;

-- A student can ask to view a unit, not only to rent it, and a viewing has a time.
ALTER TABLE "housing_requests" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'RENT';
ALTER TABLE "housing_requests" ADD COLUMN "viewingAt" TIMESTAMPTZ(6);

CREATE INDEX "housing_requests_propertyId_kind_idx" ON "housing_requests" ("propertyId", "kind");
