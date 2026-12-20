-- Adds the place a contact message is about (audit 9). Nullable and additive.
ALTER TABLE contact_messages
  ADD COLUMN IF NOT EXISTS "restaurantId" text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'contact_messages_restaurantId_fkey'
  ) THEN
    ALTER TABLE contact_messages
      ADD CONSTRAINT "contact_messages_restaurantId_fkey"
      FOREIGN KEY ("restaurantId") REFERENCES restaurants(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS contact_messages_restaurantId_createdAt_idx
  ON contact_messages ("restaurantId", "createdAt");
