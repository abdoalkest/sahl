-- A coupon changes the total, so the rule that keeps an order's arithmetic honest
-- has to know about the discount. The constraint is rebuilt with the discount
-- taken into account; existing rows (no discount) still satisfy it.
ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "orders_total_matches_parts";
ALTER TABLE "orders" ADD CONSTRAINT "orders_total_matches_parts"
  CHECK ("total" = "subtotal" + "deliveryFee" - COALESCE("discountAmount", 0));
