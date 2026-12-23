-- One more stage between "on the way" and "delivered": the driver has arrived
-- and is at the door. The timeline a student reads has seven steps, and this
-- one was missing (owner, 23 Dec 2026).
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'ARRIVED';
