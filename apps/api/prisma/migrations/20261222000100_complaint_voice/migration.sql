-- A complaint can be spoken instead of written. The bytes live on the row and are
-- never served from a public address: only the reporter and the support desk can
-- read them. The transcript is typed by the desk, because this build has no
-- speech-to-text that does not cost money.
ALTER TABLE "complaints" ADD COLUMN "audioMime" TEXT;
ALTER TABLE "complaints" ADD COLUMN "audioBytes" BYTEA;
ALTER TABLE "complaints" ADD COLUMN "audioSeconds" INTEGER;
ALTER TABLE "complaints" ADD COLUMN "audioTranscript" TEXT;
