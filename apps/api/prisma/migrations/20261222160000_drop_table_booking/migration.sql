-- Table booking is gone from the product: a student reserving a table at a
-- kitchen is not something SAHL offers. The rows and the tables behind them go
-- with it. Orders, offers and the rest are untouched.
DROP TABLE IF EXISTS "reservation_status_events";
DROP TABLE IF EXISTS "reservations";
DROP TABLE IF EXISTS "restaurant_tables";
DROP TYPE IF EXISTS "ReservationStatus";
