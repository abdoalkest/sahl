-- A driver's name should read in English on the English pages.
ALTER TABLE "users" ADD COLUMN "fullNameEn" TEXT;
