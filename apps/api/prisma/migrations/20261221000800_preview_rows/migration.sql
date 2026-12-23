-- An admin trying the student journey writes real rows: a real order in a real
-- kitchen, a real seat on a real ride. Nothing on the row said so, so the desks
-- could not tell a rehearsal from a customer. Each of the four commitments a
-- student can make carries the flag now.
ALTER TABLE "orders" ADD COLUMN "preview" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ride_bookings" ADD COLUMN "preview" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "reservations" ADD COLUMN "preview" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "housing_requests" ADD COLUMN "preview" BOOLEAN NOT NULL DEFAULT false;
