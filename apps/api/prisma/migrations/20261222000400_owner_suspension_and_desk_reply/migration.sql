-- An owner could undo a suspension the desk made: the listing went back to
-- AVAILABLE the moment he pressed "show". The row now says who took it down.
ALTER TABLE "properties" ADD COLUMN "suspendedBy" TEXT;

-- A reply from a person on the support desk was stored as the assistant's, so it
-- read like the bot answered. This says a human wrote it.
ALTER TABLE "ai_messages" ADD COLUMN "fromDesk" BOOLEAN NOT NULL DEFAULT false;
