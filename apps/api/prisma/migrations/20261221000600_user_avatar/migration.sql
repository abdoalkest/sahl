-- A provider's own face, on the account rather than on one of the profile rows:
-- a driver, a shop owner and a landlord are all asked for it before they publish,
-- and the student pages show it next to their name.
ALTER TABLE "users" ADD COLUMN "avatarUrl" TEXT;
