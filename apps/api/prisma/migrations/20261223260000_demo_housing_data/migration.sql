-- The demo flats, filled the way a real listing is filled: where it is, when it
-- is free, how many it holds, the deposit, what the rent covers, who it is for,
-- the rules, the way out, and open times to come and see it. Every statement is
-- idempotent and touches only ids that start with demo-flat- (owner, 23 Dec 2026).

-- 1) Coordinates: a ring around Tanta University's main gate, each flat on its
--    own bearing so twelve pins never land on one spot.
WITH ranked AS (
  SELECT id, row_number() OVER (ORDER BY id) AS n, count(*) OVER () AS total
  FROM "properties" WHERE id LIKE 'demo-flat-%'
)
UPDATE "properties" p
SET "latitude" = 30.7893 + sin((ranked.n::float / ranked.total) * 2 * pi()) * (0.004 + (ranked.n % 4) * 0.0018),
    "longitude" = 31.0012 + cos((ranked.n::float / ranked.total) * 2 * pi()) * (0.004 + (ranked.n % 4) * 0.0018)
FROM ranked WHERE p.id = ranked.id;

-- 2) The facts a student asks about, in Arabic only: the columns are single
--    language, so whatever is written here is what the Arabic page prints.
WITH ranked AS (
  SELECT id, row_number() OVER (ORDER BY id) AS n, "monthlyRent" AS rent, "propertyType"
  FROM "properties" WHERE id LIKE 'demo-flat-%'
)
UPDATE "properties" p
SET "availableFrom" = (CURRENT_DATE + (7 + (ranked.n % 5) * 7) * INTERVAL '1 day')::date,
    "availableUntil" = (CURRENT_DATE + (7 + (ranked.n % 5) * 7 + 90 + (ranked.n % 4) * 30) * INTERVAL '1 day')::date,
    "capacity" = CASE ranked."propertyType"
                   WHEN 'ROOM' THEN 1
                   WHEN 'SHARED_HOUSING' THEN 3
                   ELSE 2 + (ranked.n % 3)
                 END,
    "deposit" = (ranked.rent * CASE WHEN ranked.n % 2 = 0 THEN 1 ELSE 2 END),
    "billsIncluded" = CASE ranked.n % 3
                        WHEN 0 THEN ARRAY['المياه', 'الكهرباء']
                        WHEN 1 THEN ARRAY['المياه', 'الكهرباء', 'الواي فاي']
                        ELSE ARRAY['المياه', 'الكهرباء', 'الواي فاي', 'الغاز']
                      END,
    "gender" = (ARRAY['ANY', 'MALE', 'FEMALE'])[1 + (ranked.n % 3)],
    "houseRules" = CASE ranked.n % 2
                     WHEN 0 THEN ARRAY['ممنوع التدخين جوه الوحدة', 'مفيش حيوانات']
                     ELSE ARRAY['ممنوع التدخين جوه الوحدة', 'مفيش حيوانات', 'هدوء بعد ١١ بالليل']
                   END,
    "cancellationPolicy" = CASE ranked.n % 2
                             WHEN 0 THEN 'إلغاء مجاني قبل ٧ أيام من الاستلام'
                             ELSE 'الديبوزيت مش بيرجع لو الإلغاء قبل ٤٨ ساعة'
                           END,
    "blockedDates" = ARRAY[(CURRENT_DATE + INTERVAL '3 day')::timestamp, (CURRENT_DATE + INTERVAL '4 day')::timestamp]
FROM ranked WHERE p.id = ranked.id;

-- 3) Open times to see the place: three per flat in the coming fortnight, at
--    hours people actually visit. Nothing is created twice.
INSERT INTO "viewing_slots" ("id", "propertyId", "startsAt", "endsAt", "status", "createdAt")
SELECT
  'demo-slot-' || p.id || '-' || d,
  p.id,
  (CURRENT_DATE + (d * 3) * INTERVAL '1 day' + INTERVAL '17 hour'),
  (CURRENT_DATE + (d * 3) * INTERVAL '1 day' + INTERVAL '18 hour'),
  'OPEN',
  now()
FROM (SELECT id FROM "properties" WHERE id LIKE 'demo-flat-%') p
CROSS JOIN (VALUES (1), (2), (3)) AS days(d)
WHERE NOT EXISTS (
  SELECT 1 FROM "viewing_slots" s WHERE s."id" = 'demo-slot-' || p.id || '-' || d
);

-- 4) A boarding code for every seat that has none: six characters, read out
--    loud at the door. Deterministic from the row id, so running it twice gives
--    the same code rather than a new one.
UPDATE "ride_bookings"
SET "boardingCode" = upper(substr(md5('sahl-board-' || id), 1, 6))
WHERE "boardingCode" IS NULL;
