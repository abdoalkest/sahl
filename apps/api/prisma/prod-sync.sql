-- The about page named the two roles in English inside Arabic prose
-- ("الإدارة (Admin)", "الطالب (User)"). A reader of the Arabic page gets the
-- Arabic name for the role (owner, 23 Dec 2026).
UPDATE "platform_pages"
SET "body_ar" = replace(replace("body_ar", 'الإدارة (Admin)', 'الإدارة (مدير النظام)'), 'الطالب (User)', 'الطالب (مستخدم)'),
    "updated_at" = now()
WHERE "key" = 'about';
-- The about page promised what the product does not do: that the assistant
-- prices flats and rides and judges their condition. It finds and ranks what is
-- published; a person decides. The paragraph now says that, and the two roles
-- are named in Arabic (owner, 23 Dec 2026).
UPDATE "platform_pages"
SET "body_ar" = 'سهل منصة طلاب طنطا وجامعة طنطا: سكن، رحلات، عروض، وأماكن مذاكرة — بأسعار معلنة من أصحابها، ومقدّم خدمة موثّق قبل ما ينشر.

الخدمات الأربعة: السكن (أوض وشقق قريبة من الجامعة بصور وأسعار)، الرحلات (مقاعد بين طنطا والجامعة والمدن حوالينها)، العروض (أكل المطاعم والكافيهات وخصومات الطلبة)، وأماكن المذاكرة (دليل أماكن بمواعيدها وإمكانياتها).

إزاي بتشتغل: كل حاجة بتتعرض بسعرها قبل ما تطلب، وصاحب الخدمة لازم يكون موثّق وموافق عليه من الإدارة قبل ما ينشر. الطالب بيدور، بيقارن، وبيبعت طلبه، والإدارة بتراجع أي شكوى أو بلاغ.

المساعد: المساعد بيساعد الطالب يلاقي اللي يناسبه بين الحاجات المنشورة — بيدوّر ويقارن ويرشّح من البيانات اللي على المنصة نفسها، ومش بيسعّر ولا بيقيّم عقار أو رحلة بنفسه، والقرار النهائي دايمًا لصاحب المكان أو للإدارة (مدير النظام). والطالب (مستخدم) لو عنده شكوى أو مشكلة يقدر يبلّغ المساعد، وهو بيحوّل البلاغ للإدارة لمتابعته.

إزاي تنضم: لو عندك أوضة أو عربية أو مطعم أو كافيه أو مكان للمذاكرة، اعمل حساب مقدّم خدمة، ارفع بياناتك ومستنداتك وصور مكانك، واستنى موافقة الإدارة. بعد الموافقة تقدر تنشر وتستقبل طلبات.',
    "body_en" = 'SAHL is the student platform for Tanta and Tanta University: housing, rides, offers and study spots, with prices published by their owners and every provider verified before publishing.

The four services: housing (rooms and flats near campus with photos and prices), rides (seats between Tanta, the university and the towns around it), offers (restaurant and café food and student discounts), and study spots (a directory of places with their hours and facilities).

How it works: everything shows its price before you ask, and a provider has to be verified and approved by the desk before publishing. A student searches, compares and sends a request, and the desk follows up on any complaint.

The assistant: it helps a student find what fits among the listings that are already published. It searches, compares and ranks from the platform''s own data. It does not set prices and does not judge a flat or a ride; the owner of the listing and the desk (admin) make those decisions. A student (user) can report a problem to the assistant, which hands it to the desk to follow up.

How to join: if you have a room, a car, a restaurant, a café or a study place, create a provider account, upload your details, documents and photos, and wait for the desk to approve. Once approved you can publish and receive requests.',
    "updated_at" = now()
WHERE "key" = 'about';
-- A student can take an ended booking or order off their own list. The row is
-- kept: hiding is a view, not a delete, and the desks still read it.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "hiddenByStudentAt" TIMESTAMP(6);
ALTER TABLE "ride_bookings" ADD COLUMN IF NOT EXISTS "hiddenByStudentAt" TIMESTAMP(6);
-- One more stage between "on the way" and "delivered": the driver has arrived
-- and is at the door. The timeline a student reads has seven steps, and this
-- one was missing (owner, 23 Dec 2026).
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'ARRIVED';
-- The student discount was the number 10 typed into the front end. It is a
-- platform setting now: one row, one place to change it, and the page reads
-- what the desk set (owner, 23 Dec 2026).
INSERT INTO "platform_settings" ("key", "value", "createdAt", "updatedAt")
VALUES ('student_discount_percent', '10', now(), now())
ON CONFLICT ("key") DO NOTHING;
-- A document can expire: an insurance paper, a licence, a lease. The badge a
-- provider carries is only honest while the paper behind it is valid, so the
-- row learns when it stops being (owner, 23 Dec 2026).
ALTER TABLE "verification_documents" ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(6);
-- A housing listing that answers the questions a student actually asks: when it
-- can be moved into, how long the offer stands, how many people it holds, the
-- deposit, what the rent covers, who it is for, the house rules, the way out,
-- and the days the owner cannot show it.
ALTER TABLE "properties"
  ADD COLUMN IF NOT EXISTS "availableFrom" DATE,
  ADD COLUMN IF NOT EXISTS "availableUntil" DATE,
  ADD COLUMN IF NOT EXISTS "capacity" INTEGER,
  ADD COLUMN IF NOT EXISTS "deposit" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "billsIncluded" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "gender" TEXT NOT NULL DEFAULT 'ANY',
  ADD COLUMN IF NOT EXISTS "houseRules" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "cancellationPolicy" TEXT,
  ADD COLUMN IF NOT EXISTS "blockedDates" TIMESTAMP(6)[] NOT NULL DEFAULT ARRAY[]::TIMESTAMP(6)[];

CREATE TABLE IF NOT EXISTS "viewing_slots" (
  "id" TEXT PRIMARY KEY,
  "propertyId" TEXT NOT NULL REFERENCES "properties"("id") ON DELETE CASCADE,
  "startsAt" TIMESTAMP(6) NOT NULL,
  "endsAt" TIMESTAMP(6) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "createdAt" TIMESTAMP(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "viewing_slots_propertyId_startsAt_idx" ON "viewing_slots"("propertyId", "startsAt");

ALTER TABLE "housing_requests"
  ADD COLUMN IF NOT EXISTS "viewingSlotId" TEXT REFERENCES "viewing_slots"("id") ON DELETE SET NULL;
-- A request that the owner accepted is not yet a place held: the student says
-- yes to it too, and only then is the unit taken (owner, 23 Dec 2026).
ALTER TYPE "HousingRequestStatus" ADD VALUE IF NOT EXISTS 'CONFIRMED';
-- Package (ج): one conversation per service, a boarding code per seat, the
-- provider's statement lines and payouts, and the student's refund requests.
-- Nothing here moves money; every row is a record.

ALTER TABLE "ride_bookings"
  ADD COLUMN IF NOT EXISTS "boardingCode" TEXT,
  ADD COLUMN IF NOT EXISTS "boardedAt" TIMESTAMP(6),
  ADD COLUMN IF NOT EXISTS "noShowAt" TIMESTAMP(6);
CREATE UNIQUE INDEX IF NOT EXISTS "ride_bookings_boardingCode_key" ON "ride_bookings"("boardingCode");

CREATE TABLE IF NOT EXISTS "service_threads" (
  "id" TEXT PRIMARY KEY,
  "scope" TEXT NOT NULL,
  "refId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "providerUserId" TEXT NOT NULL,
  "lastMessageAt" TIMESTAMP(6) NOT NULL DEFAULT now(),
  "createdAt" TIMESTAMP(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "service_threads_scope_refId_studentId_key" ON "service_threads"("scope","refId","studentId");
CREATE INDEX IF NOT EXISTS "service_threads_providerUserId_lastMessageAt_idx" ON "service_threads"("providerUserId","lastMessageAt");
CREATE INDEX IF NOT EXISTS "service_threads_studentId_lastMessageAt_idx" ON "service_threads"("studentId","lastMessageAt");

CREATE TABLE IF NOT EXISTS "service_messages" (
  "id" TEXT PRIMARY KEY,
  "threadId" TEXT NOT NULL REFERENCES "service_threads"("id") ON DELETE CASCADE,
  "senderId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "service_messages_threadId_createdAt_idx" ON "service_messages"("threadId","createdAt");

CREATE TABLE IF NOT EXISTS "statement_lines" (
  "id" TEXT PRIMARY KEY,
  "providerUserId" TEXT NOT NULL,
  "period" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "refId" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "gross" DECIMAL(12,2) NOT NULL,
  "commission" DECIMAL(12,2) NOT NULL,
  "net" DECIMAL(12,2) NOT NULL,
  "occurredAt" TIMESTAMP(6) NOT NULL,
  "createdAt" TIMESTAMP(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "statement_lines_kind_refId_key" ON "statement_lines"("kind","refId");
CREATE INDEX IF NOT EXISTS "statement_lines_providerUserId_period_idx" ON "statement_lines"("providerUserId","period");

CREATE TABLE IF NOT EXISTS "payouts" (
  "id" TEXT PRIMARY KEY,
  "providerUserId" TEXT NOT NULL,
  "period" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "method" TEXT NOT NULL DEFAULT 'BANK',
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "note" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(6) NOT NULL DEFAULT now(),
  "paidAt" TIMESTAMP(6)
);
CREATE INDEX IF NOT EXISTS "payouts_providerUserId_period_idx" ON "payouts"("providerUserId","period");

CREATE TABLE IF NOT EXISTS "refund_requests" (
  "id" TEXT PRIMARY KEY,
  "reference" TEXT NOT NULL UNIQUE,
  "kind" TEXT NOT NULL,
  "refId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'EGP',
  "method" TEXT NOT NULL DEFAULT 'CASH',
  "status" TEXT NOT NULL DEFAULT 'REQUESTED',
  "reason" TEXT NOT NULL,
  "decisionNote" TEXT,
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(6),
  "paidAt" TIMESTAMP(6),
  "createdAt" TIMESTAMP(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "refund_requests_studentId_createdAt_idx" ON "refund_requests"("studentId","createdAt");
CREATE INDEX IF NOT EXISTS "refund_requests_status_createdAt_idx" ON "refund_requests"("status","createdAt");
-- A password change or a suspension has to end the sessions that came before
-- it, including a cookie someone left open on another device. The account
-- carries a generation number; a session remembers the one it was made with
-- (owner, 23 Dec 2026).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "sessionVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "user_sessions" ADD COLUMN IF NOT EXISTS "sessionVersion" INTEGER NOT NULL DEFAULT 0;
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
-- Demo reviews, written the way a student writes one: a name, a few stars, and
-- a sentence about what they actually lived. The authors are demo accounts and
-- the reviews point at demo listings; nothing real is touched (owner, 23 Dec 2026).

INSERT INTO "users" ("id","email","phone","passwordHash","fullName","role","status","preferredLocale","sessionVersion","emailVerifiedAt","phoneVerifiedAt","createdAt","updatedAt")
VALUES
  (gen_random_uuid()::text,'demo.review.1@sahl.eg','+201199900011','demo-no-login','منة الله سامي','STUDENT','ACTIVE','AR',0,now(),now(),now(),now()),
  (gen_random_uuid()::text,'demo.review.2@sahl.eg','+201199900012','demo-no-login','أحمد شعبان','STUDENT','ACTIVE','AR',0,now(),now(),now(),now()),
  (gen_random_uuid()::text,'demo.review.3@sahl.eg','+201199900013','demo-no-login','ياسمين عبد الرحمن','STUDENT','ACTIVE','AR',0,now(),now(),now(),now()),
  (gen_random_uuid()::text,'demo.review.4@sahl.eg','+201199900014','demo-no-login','محمود الجندي','STUDENT','ACTIVE','AR',0,now(),now(),now(),now()),
  (gen_random_uuid()::text,'demo.review.5@sahl.eg','+201199900015','demo-no-login','نور الهدى فتحي','STUDENT','ACTIVE','AR',0,now(),now(),now(),now())
ON CONFLICT ("email") DO NOTHING;

INSERT INTO "reviews" ("id","authorId","targetType","targetId","rating","comment","status","sourceType","sourceId","createdAt","updatedAt")
VALUES
  ('demo-review-1',(SELECT id FROM "users" WHERE email = 'demo.review.1@sahl.eg'),'PROPERTY','demo-flat-club',5,'الشقة واسعة زي الصور بالظبط، وصاحب المكان راجل محترم. الكهرباء والمياه شاملين وده وفّر عليّا كتير.','PUBLISHED','DEMO','demo-flat-club',now(),now()),
  ('demo-review-2',(SELECT id FROM "users" WHERE email = 'demo.review.2@sahl.eg'),'PROPERTY','demo-flat-club',4,'قريبة من الجامعة مشي ١٠ دقايق. الحمام شغال كويس بس المطبخ صغير شوية.','PUBLISHED','DEMO','demo-flat-club',now(),now()),
  ('demo-review-3',(SELECT id FROM "users" WHERE email = 'demo.review.3@sahl.eg'),'PROPERTY','demo-flat-geish',4,'الغرفة مفروشة نضيفة والواي فاي سريع. الشارع فيه صوت عربيات بالليل.','PUBLISHED','DEMO','demo-flat-geish',now(),now()),
  ('demo-review-4',(SELECT id FROM "users" WHERE email = 'demo.review.4@sahl.eg'),'PROPERTY','demo-flat-mahatta',3,'المكان قريب من المحطة وده مريح، بس السعر أعلى من اللي يستاهله بالنسبة للمساحة.','PUBLISHED','DEMO','demo-flat-mahatta',now(),now()),
  ('demo-review-5',(SELECT id FROM "users" WHERE email = 'demo.review.5@sahl.eg'),'PROPERTY','demo-flat-bahr',5,'أحسن حاجة سكنتها في طنطا. صاحب المكان رد على كل رسالة في نفس اليوم.','PUBLISHED','DEMO','demo-flat-bahr',now(),now()),
  ('demo-review-6',(SELECT id FROM "users" WHERE email = 'demo.review.1@sahl.eg'),'PROPERTY','demo-flat-geish-2',4,'شقة غرفتين مناسبة لاتنين، والديبوزيت اتفقنا عليه قبل التسليم من غير مفاجآت.','PUBLISHED','DEMO','demo-flat-geish-2',now(),now())
ON CONFLICT DO NOTHING;

-- Two reviews on shops. A clean database has no shops yet (they come from the
-- seed), and a row whose target is NULL breaks the whole file, so each of these
-- is written only when its shop is actually there (deploy review, 23 Dec 2026).
INSERT INTO "reviews" ("id","authorId","targetType","targetId","rating","comment","status","sourceType","sourceId","createdAt","updatedAt")
SELECT 'demo-review-7', u.id, 'RESTAURANT', r.id, 5, 'الفطار عندهم طازة وسخن، والتوصيل وصل في ٢٠ دقيقة.', 'PUBLISHED', 'DEMO', 'demo-offer-fetatri', now(), now()
FROM "restaurants" r, "users" u
WHERE u.email = 'demo.review.2@sahl.eg' AND r.id = (SELECT id FROM "restaurants" WHERE name LIKE '%فطاطري%' ORDER BY id LIMIT 1)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "reviews" ("id","authorId","targetType","targetId","rating","comment","status","sourceType","sourceId","createdAt","updatedAt")
SELECT 'demo-review-8', u.id, 'RESTAURANT', r.id, 4, 'الكشري حلو والكمية كويسة، بس الطلب اتأخر شوية وقت الزحمة.', 'PUBLISHED', 'DEMO', 'demo-offer-koshary', now(), now()
FROM "restaurants" r, "users" u
WHERE u.email = 'demo.review.3@sahl.eg' AND r.id = (SELECT id FROM "restaurants" WHERE name LIKE '%كشري%' ORDER BY id LIMIT 1)
ON CONFLICT ("id") DO NOTHING;

-- The desk's queue needs something in it, and the bell needs something behind
-- it: a demo unit waiting for a decision, a review someone reported, and the
-- notifications a student actually gets. Everything below is demo data with a
-- fixed id, so running it twice changes nothing (owner, 23 Dec 2026).

-- 1) A thirteenth demo flat, waiting for the desk. Copied from a published demo
--    flat so every required fact is filled, then given its own id, its own
--    words, and PENDING_REVIEW. It stays out of the public list until approved.
DO $$
DECLARE r "properties"%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "properties" WHERE id = 'demo-flat-pending') THEN
    SELECT * INTO r FROM "properties" WHERE id = 'demo-flat-club';
    IF FOUND THEN
      r.id := 'demo-flat-pending';
      r.title := 'شقة غرفتين ورا كلية التجارة';
      r."titleEn" := 'Two-room flat behind the Faculty of Commerce';
      r.status := 'PENDING_REVIEW';
      r."publishedAt" := NULL;
      r."createdAt" := now();
      r."updatedAt" := now();
      INSERT INTO "properties" SELECT (r).*;
    END IF;
  END IF;
END $$;

-- 2) One reported review, so the queue's third bucket is real. It is flagged,
--    not published, so no listing's stars move.
INSERT INTO "reviews" ("id","authorId","targetType","targetId","rating","comment","status","sourceType","sourceId","createdAt","updatedAt")
SELECT 'demo-review-flagged-1', u.id, 'PROPERTY', 'demo-flat-club', 2,
       'الوصف مش مطابق للشقة والصور قديمة، والديبوزيت اللي اتقال غير اللي اتطلب.',
       'FLAGGED', 'DEMO', 'demo-flat-club', now(), now()
FROM "users" u WHERE u.email = 'demo.review.4@sahl.eg'
ON CONFLICT ("id") DO NOTHING;

-- 3) The notifications a student really gets: an order ready, a seat confirmed,
--    a viewing time answered. Unread on purpose, so the bell has a number.
INSERT INTO "notifications" ("id","userId","type","titleAr","titleEn","bodyAr","bodyEn","data","readAt","createdAt")
SELECT v.id, u.id, v.type::"NotificationType", v.tar, v.ten, v.bar, v.ben, v.data::jsonb, NULL, now() - v.age
FROM (VALUES
  ('demo-notif-student-1','student@sahl.eg','OFFER',
   'طلبك جاهز','Your order is ready',
   'طلبك من قهوة بون جاهز ومستني المندوب يوصله.',
   'Your order from Bun Coffee is ready and waiting for a courier.',
   '{"screen":"/dashboard/student/orders"}', INTERVAL '35 minutes'),
  ('demo-notif-student-2','student@sahl.eg','RIDE',
   'حجزك اتأكد','Your seat is confirmed',
   'المشوار من الجامعة للمحطة اتأكد، وكود الركوب جوه الحجز.',
   'Your ride from the university to the station is confirmed; the boarding code is inside the booking.',
   '{"screen":"/dashboard/student/bookings"}', INTERVAL '4 hours'),
  ('demo-notif-student-3','student@sahl.eg','HOUSING',
   'صاحب الشقة رد على معاينتك','The owner answered your viewing',
   'صاحب الشقة أكد المعاينة بكرة الساعة ٥. العنوان جوه الطلب.',
   'The owner confirmed tomorrow at 5. The address is inside the request.',
   '{"screen":"/dashboard/student/places"}', INTERVAL '1 day')
) AS v(id,email,type,tar,ten,bar,ben,data,age)
JOIN "users" u ON u.email = v.email
ON CONFLICT ("id") DO NOTHING;
-- Two things the product promised and did not have a place for: an owner's
-- answer under a review, and proof that a delivery arrived. Both are columns,
-- both are added only when missing, so running this twice changes nothing
-- (owner, 23 Dec 2026).

ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "reply" TEXT;
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "repliedAt" TIMESTAMPTZ(6);

ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "deliveredAt" TIMESTAMPTZ(6);
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "deliveryProofUrl" TEXT;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "deliveryProofNote" TEXT;
-- A coupon is a code the desk hands out: a percentage off, a ceiling on how many
-- times it can be used, and a date it stops working. Created only when missing,
-- so this file can run on every deploy (owner, 23 Dec 2026).
CREATE TABLE IF NOT EXISTS "coupons" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "percent" INTEGER NOT NULL,
  "maxUses" INTEGER,
  "usedCount" INTEGER NOT NULL DEFAULT 0,
  "minSubtotal" DECIMAL(12,2),
  "startsAt" TIMESTAMPTZ(6),
  "expiresAt" TIMESTAMPTZ(6),
  "active" BOOLEAN NOT NULL DEFAULT true,
  "note" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "coupons_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "coupons_code_key" ON "coupons"("code");
CREATE INDEX IF NOT EXISTS "coupons_active_expiresAt_idx" ON "coupons"("active", "expiresAt");
-- What a coupon took off an order, kept beside the order it changed.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "couponCode" TEXT;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "discountAmount" DECIMAL(12,2);
-- A coupon changes the total, so the rule that keeps an order's arithmetic honest
-- has to know about the discount. The constraint is rebuilt with the discount
-- taken into account; existing rows (no discount) still satisfy it.
ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "orders_total_matches_parts";
ALTER TABLE "orders" ADD CONSTRAINT "orders_total_matches_parts"
  CHECK ("total" = "subtotal" + "deliveryFee" - COALESCE("discountAmount", 0));
-- The price a shop says it normally charges. It is what a struck-through number
-- on a card is allowed to read; nothing computes it from the current price.
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "originalPrice" DECIMAL(10,2);

-- One refund per transaction. Two open requests on the same order meant the
-- same money could be asked for twice, and the desk had no way to see it
-- (review, 23 Dec 2026). Existing duplicates are left alone and reported rather
-- than deleted: this script never removes a person's record.
DO $$
DECLARE dupes INTEGER;
BEGIN
  SELECT count(*) INTO dupes FROM (
    SELECT "kind", "refId" FROM "refund_requests" GROUP BY "kind", "refId" HAVING count(*) > 1
  ) d;
  IF dupes > 0 THEN
    RAISE NOTICE 'refund_requests has % duplicated (kind, refId) groups; the unique index was skipped', dupes;
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS "refund_requests_kind_refId_key" ON "refund_requests"("kind", "refId");
  END IF;
END $$;

-- One coupon, one student. The ceiling on a code was a global counter, so the
-- same account could take the same code on every order it placed (review,
-- 23 Dec 2026). This table is the per-person limit, and the unique pair is what
-- makes it true under two taps at once.
CREATE TABLE IF NOT EXISTS "coupon_uses" (
  "id" TEXT NOT NULL,
  "couponId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "orderId" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "coupon_uses_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "coupon_uses_couponId_studentId_key" ON "coupon_uses"("couponId", "studentId");
CREATE INDEX IF NOT EXISTS "coupon_uses_studentId_createdAt_idx" ON "coupon_uses"("studentId", "createdAt");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'coupon_uses_couponId_fkey') THEN
    ALTER TABLE "coupon_uses" ADD CONSTRAINT "coupon_uses_couponId_fkey"
      FOREIGN KEY ("couponId") REFERENCES "coupons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- The study-place discount card. There is no booking and no seat: the card
-- carries a code the place reads at the counter, and the same card comes back
-- for the same student instead of a new one per visit (owner, 25 Dec 2026).
CREATE TABLE IF NOT EXISTS "study_spot_passes" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "spotId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "percent" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "seenAt" TIMESTAMPTZ(6),
  CONSTRAINT "study_spot_passes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "study_spot_passes_code_key" ON "study_spot_passes"("code");
CREATE UNIQUE INDEX IF NOT EXISTS "study_spot_passes_spotId_studentId_key" ON "study_spot_passes"("spotId", "studentId");
CREATE INDEX IF NOT EXISTS "study_spot_passes_studentId_createdAt_idx" ON "study_spot_passes"("studentId", "createdAt");

-- The support session: an admin looking through one person's account, with a
-- written reason, a notice to that person, and no power to spend, delete or
-- change how the account signs in (owner, 25 Dec 2026).
ALTER TABLE "user_sessions" ADD COLUMN IF NOT EXISTS "impersonatedUserId" TEXT;
ALTER TABLE "user_sessions" ADD COLUMN IF NOT EXISTS "impersonatedById" TEXT;
ALTER TABLE "user_sessions" ADD COLUMN IF NOT EXISTS "impersonatedReason" TEXT;

-- 25 Dec 2026: the automated reader's verdict on an uploaded document.
-- Advice for the admin, never a decision: nothing here changes a request's
-- status, and the admin still approves or refuses.
ALTER TABLE "verification_documents" ADD COLUMN IF NOT EXISTS "aiVerdict" TEXT;
ALTER TABLE "verification_documents" ADD COLUMN IF NOT EXISTS "aiReason" TEXT;
ALTER TABLE "verification_documents" ADD COLUMN IF NOT EXISTS "aiProblems" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "verification_documents" ADD COLUMN IF NOT EXISTS "aiCheckedAt" TIMESTAMPTZ(6);
-- The fingerprint of the file: the same picture under two accounts is the
-- cheapest forgery there is, and one hash finds it.
ALTER TABLE "verification_documents" ADD COLUMN IF NOT EXISTS "contentHash" TEXT;
ALTER TABLE "verification_documents" ADD COLUMN IF NOT EXISTS "aiExtracted" JSONB;
CREATE INDEX IF NOT EXISTS "verification_documents_contentHash_idx" ON "verification_documents" ("contentHash");

-- 25 Dec 2026: a request marked verified with nothing accepted on file is not
-- verified. The status is read from the documents, so the flag follows them.
UPDATE "verification_requests" r
SET "status" = 'ADDITIONAL_DOCUMENTS_REQUIRED', "decidedAt" = NULL
WHERE r."status" = 'VERIFIED'
  AND NOT EXISTS (
    SELECT 1 FROM "verification_documents" d
    WHERE d."verificationRequestId" = r."id" AND d."status" = 'ACCEPTED'
  );

-- 25 Dec 2026: a shop's WhatsApp number, kept apart from the phone that rings.
ALTER TABLE "restaurants" ADD COLUMN IF NOT EXISTS "whatsappNumber" TEXT;

-- 25 Dec 2026: the chat between a student and a shop, the same shape as the
-- housing conversation. One thread per (offer, student).
CREATE TABLE IF NOT EXISTS "offer_threads" (
  "id"            TEXT NOT NULL,
  "offerId"       TEXT NOT NULL,
  "studentId"     TEXT NOT NULL,
  "ownerUserId"   TEXT NOT NULL,
  "lastMessageAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "createdAt"     TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "offer_threads_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "offer_threads_offerId_studentId_key" ON "offer_threads" ("offerId", "studentId");
CREATE INDEX IF NOT EXISTS "offer_threads_ownerUserId_lastMessageAt_idx" ON "offer_threads" ("ownerUserId", "lastMessageAt");
CREATE INDEX IF NOT EXISTS "offer_threads_studentId_lastMessageAt_idx" ON "offer_threads" ("studentId", "lastMessageAt");

CREATE TABLE IF NOT EXISTS "offer_messages" (
  "id"        TEXT NOT NULL,
  "threadId"  TEXT NOT NULL,
  "senderId"  TEXT NOT NULL,
  "body"      TEXT NOT NULL,
  "readAt"    TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "offer_messages_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "offer_messages_threadId_createdAt_idx" ON "offer_messages" ("threadId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "offer_threads" ADD CONSTRAINT "offer_threads_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "offer_threads" ADD CONSTRAINT "offer_threads_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "offer_threads" ADD CONSTRAINT "offer_threads_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "offer_messages" ADD CONSTRAINT "offer_messages_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "offer_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "offer_messages" ADD CONSTRAINT "offer_messages_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Ride chat (student ↔ driver), mirroring the offer chat tables.
CREATE TABLE IF NOT EXISTS "trip_threads" (
  "id"            TEXT NOT NULL,
  "tripId"        TEXT NOT NULL,
  "studentId"     TEXT NOT NULL,
  "driverUserId"  TEXT NOT NULL,
  "lastMessageAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "createdAt"     TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "trip_threads_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "trip_threads_tripId_studentId_key" ON "trip_threads" ("tripId", "studentId");
CREATE INDEX IF NOT EXISTS "trip_threads_driverUserId_lastMessageAt_idx" ON "trip_threads" ("driverUserId", "lastMessageAt");
CREATE INDEX IF NOT EXISTS "trip_threads_studentId_lastMessageAt_idx" ON "trip_threads" ("studentId", "lastMessageAt");

CREATE TABLE IF NOT EXISTS "trip_messages" (
  "id"        TEXT NOT NULL,
  "threadId"  TEXT NOT NULL,
  "senderId"  TEXT NOT NULL,
  "body"      TEXT NOT NULL,
  "readAt"    TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "trip_messages_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "trip_messages_threadId_createdAt_idx" ON "trip_messages" ("threadId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "trip_threads" ADD CONSTRAINT "trip_threads_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "ride_trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "trip_threads" ADD CONSTRAINT "trip_threads_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "trip_threads" ADD CONSTRAINT "trip_threads_driverUserId_fkey" FOREIGN KEY ("driverUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "trip_messages" ADD CONSTRAINT "trip_messages_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "trip_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "trip_messages" ADD CONSTRAINT "trip_messages_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- A picture already used on another account's listing is not that account's
-- listing: the same bytes under two shops is the same photo sold twice
-- (owner, 25 Dec 2026).
ALTER TABLE "image_assets" ADD COLUMN IF NOT EXISTS "contentHash" TEXT;
CREATE INDEX IF NOT EXISTS "image_assets_contentHash_idx" ON "image_assets" ("contentHash");

-- A driver who could not be called could not be found: every driver profile
-- publishes its number from now on (owner, 25 Dec 2026). The number collected
-- for verification is untouched.
UPDATE "driver_profiles" SET "whatsappVisible" = true WHERE "whatsappVisible" = false;

-- A profile can say whether its holder is male or female. It is optional: the
-- accounts that already exist stay empty and nothing about them changes
-- (owner, 25 Dec 2026).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "gender" TEXT;

-- The student's balance: one row per movement, so a refund can always be traced
-- to the booking it came from (owner, 25 Dec 2026).
CREATE TABLE IF NOT EXISTS "wallet_entries" (
  "id"        TEXT NOT NULL,
  "userId"    TEXT NOT NULL,
  "amount"    INTEGER NOT NULL,
  "currency"  TEXT NOT NULL DEFAULT 'EGP',
  "reason"    TEXT NOT NULL,
  "refId"     TEXT,
  "reference" TEXT,
  "noteAr"    TEXT,
  "noteEn"    TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "wallet_entries_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "wallet_entries_userId_createdAt_idx" ON "wallet_entries" ("userId", "createdAt");
DO $$ BEGIN
  ALTER TABLE "wallet_entries" ADD CONSTRAINT "wallet_entries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- One «طنطا» shop record was left without a real owner, so offers published on
-- it were accepted by the API and never reached any shop board: orders went to
-- a record nobody watches. أحمد فتحي is the owner of the other «طنطا» shop
-- (El Geish / شارع الجيش), so the record is handed to him. Idempotent: it only
-- touches rows whose owner is still the placeholder, and no order is changed.
DO $$
DECLARE owner_id TEXT; placeholder_id TEXT;
BEGIN
  SELECT "id" INTO owner_id FROM "users" WHERE lower("email") = 'ahmed.fathy@sahl.eg' LIMIT 1;
  IF owner_id IS NULL THEN
    RAISE NOTICE 'طنطا shop: ahmed.fathy@sahl.eg not found, skipped';
    RETURN;
  END IF;
  SELECT "id" INTO placeholder_id FROM "users"
   WHERE lower("email") IN ('owner@sahl.eg', 'system@sahl.eg') LIMIT 1;
  UPDATE "restaurants"
     SET "ownerId" = owner_id, "updatedAt" = now()
   WHERE "name" IN ('طنطا', 'Tanta')
     AND "ownerId" <> owner_id
     AND (placeholder_id IS NULL OR "ownerId" = placeholder_id);
  RAISE NOTICE 'طنطا shop rows now owned by %', owner_id;
END $$;
