-- The two content types that had no English name: a study spot and a flat.
ALTER TABLE "study_spots" ADD COLUMN "nameEn" TEXT;
ALTER TABLE "properties" ADD COLUMN "titleEn" TEXT;
ALTER TABLE "properties" ADD COLUMN "descriptionEn" TEXT;
