-- Two things the product promised and did not have a place for: an owner's
-- answer under a review, and proof that a delivery arrived. Both are columns,
-- both are added only when missing, so running this twice changes nothing
-- (owner, 23 Dec 2026).

ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "reply" TEXT;
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "repliedAt" TIMESTAMPTZ(6);

ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "deliveredAt" TIMESTAMPTZ(6);
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "deliveryProofUrl" TEXT;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "deliveryProofNote" TEXT;
