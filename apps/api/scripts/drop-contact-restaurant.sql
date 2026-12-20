-- Reverses scripts/add-contact-restaurant.sql. Nothing else references it.
DROP INDEX IF EXISTS contact_messages_restaurantId_createdAt_idx;
ALTER TABLE contact_messages DROP CONSTRAINT IF EXISTS "contact_messages_restaurantId_fkey";
ALTER TABLE contact_messages DROP COLUMN IF EXISTS "restaurantId";
