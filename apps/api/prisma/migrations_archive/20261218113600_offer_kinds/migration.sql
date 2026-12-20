CREATE TYPE "OfferKind" AS ENUM ('FOOD', 'STUDENT_DISCOUNT');
ALTER TABLE "offers" ADD COLUMN "kind" "OfferKind" NOT NULL DEFAULT 'STUDENT_DISCOUNT',
  ADD COLUMN "quantityAvailable" INTEGER,
  ADD COLUMN "pickupEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "deliveryEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "deliveryFee" DECIMAL(10, 2),
  ADD COLUMN "preparationMinutes" INTEGER;
ALTER TABLE "offers" ADD CONSTRAINT "food_offers_operating_fields" CHECK (
  "kind" <> 'FOOD' OR "status" IN ('DRAFT', 'REJECTED') OR (
    "restaurantId" IS NOT NULL AND "businessType" IN ('RESTAURANT', 'CAFE')
    AND "price" IS NOT NULL AND "quantityAvailable" IS NOT NULL AND "quantityAvailable" >= 0
    AND "preparationMinutes" IS NOT NULL AND "preparationMinutes" > 0
    AND ("pickupEnabled" OR "deliveryEnabled")
    AND (NOT "deliveryEnabled" OR ("deliveryFee" IS NOT NULL AND "deliveryFee" >= 0))
  )
);
