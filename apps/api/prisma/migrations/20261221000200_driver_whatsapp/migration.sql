-- The driver profile carries the same two fields as the owner profile: the
-- number he chooses to show and the switch that shows it. The schema declared
-- them from the start but the earlier migration only created the owner's, so
-- every signed-in request failed while Prisma selected the driver relation.
ALTER TABLE "driver_profiles" ADD COLUMN "contactWhatsapp" TEXT;
ALTER TABLE "driver_profiles" ADD COLUMN "whatsappVisible" BOOLEAN NOT NULL DEFAULT false;
