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
