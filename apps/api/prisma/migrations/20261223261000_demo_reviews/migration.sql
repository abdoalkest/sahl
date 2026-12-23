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

