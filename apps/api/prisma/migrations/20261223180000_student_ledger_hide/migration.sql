-- A student can take an ended booking or order off their own list. The row is
-- kept: hiding is a view, not a delete, and the desks still read it.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "hiddenByStudentAt" TIMESTAMP(6);
ALTER TABLE "ride_bookings" ADD COLUMN IF NOT EXISTS "hiddenByStudentAt" TIMESTAMP(6);
