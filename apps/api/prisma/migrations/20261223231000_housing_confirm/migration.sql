-- A request that the owner accepted is not yet a place held: the student says
-- yes to it too, and only then is the unit taken (owner, 23 Dec 2026).
ALTER TYPE "HousingRequestStatus" ADD VALUE IF NOT EXISTS 'CONFIRMED';
