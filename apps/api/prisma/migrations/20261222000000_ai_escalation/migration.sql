-- The assistant answers from the catalogue, and when it cannot it has to be able
-- to hand the conversation to a person: the student stays in the same thread and
-- the desk finds it waiting.
ALTER TABLE "ai_conversations" ADD COLUMN "needsHuman" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ai_conversations" ADD COLUMN "escalatedAt" TIMESTAMPTZ(6);
ALTER TABLE "ai_conversations" ADD COLUMN "handledBy" TEXT;
ALTER TABLE "ai_conversations" ADD COLUMN "handledAt" TIMESTAMPTZ(6);
CREATE INDEX "ai_conversations_needsHuman_escalatedAt_idx" ON "ai_conversations" ("needsHuman", "escalatedAt");
