-- The price a shop says it normally charges. It is what a struck-through number
-- on a card is allowed to read; nothing computes it from the current price.
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "originalPrice" DECIMAL(10,2);
