# Operations

The things that run on a schedule or on a bad day. Everything here is free: no
paid service, no dashboard the project does not already have.

## Where tests are allowed to run

The test suite creates accounts, orders, bookings and rides, and some of it
deletes them again. **It must never point at the database production uses.**

- Local runs go to the Neon branch `test` in the `sahl` project. The branch is
  a copy of production that anyone can reset; `apps/api/.env` names it, and the
  connection string is a secret that lives only there and in the Vercel
  environment, never in a commit, a message or a doc.
- CI does not touch Neon at all: the workflow starts a throwaway Postgres in the
  runner, applies the migrations and runs the suite against that.
- The migration baseline and any experiment that rewrites schema are tried on a
  disposable copy first (the `test` branch, or a fresh database), never on
  production.
- If a run ever does hit production by mistake, the cleanup is the one in
  `docs/demo-catalog.md`: find the rows by their `@example.invalid` accounts and
  remove them children-first.

The demo catalog in `docs/demo-catalog.md` is what fills the site afterwards;
it hangs off real accounts and survives a test run.

## Audit log and sign-in retention

| What | Kept | Why |
| --- | --- | --- |
| Admin and business events in `audit_logs` | 24 months | Long enough to answer "who changed this" across a full year and the one after it. |
| Sign-in events (`LOGIN*`, `AUTH*`, `SESSION*`, `SIGN_IN*`, `LOGOUT*`) | 90 days | Enough to investigate a suspicious sign-in without keeping sign-in history forever. |
| `user_sessions` rows | 90 days past expiry | The session itself expires in days; the record of it is what is kept. |
| `verification_codes` | 90 days past expiry | Expired codes prove nothing after that. |
| `idempotency_keys` | 24 hours | A retry window, not a record. |
| `rate_limit_hits` | 24 hours | Throttling needs the last few minutes, not the last month. |
| `ai_usage_logs`, `ai_messages` | 90 days | Enough to see what the assistant was asked, without keeping transcripts forever. |
| `notifications` | 180 days | A notice is for the person, not the record. |
| `image_assets` | 30 days, and only when nothing points at the picture | A shop's cover can be a year old and still be its face, so usage decides, not age. |
| Hidden `reviews` | 1 year | Off the site already, and the author asked to be gone. |

    npm run retention:dry    # what would go
    npm run retention        # remove it

The script is `scripts/retention.mjs` — one script, one policy, and the only
place these windows are written in code. `apps/api/test/retention.mjs` proves the
audit windows and the image rule on rows the test owns: an image a live listing
still points at stays even when it is old, and one nothing points at goes.

Run it monthly, or when the log table starts to feel heavy. It is safe to run
twice.

## Backup and restore

    npm run backup:check

This takes a real `pg_dump` of the live database, restores it into a scratch
schema beside the live one, and compares every table: row count and a content
fingerprint. The scratch schema is dropped at the end.

The full rehearsal — the one that matters — dumps production and restores it
into a **separate database on another Neon branch**, then compares every table
row for row. Last run, 20 Dec 2026: `pg_dump 18.7` against Postgres 18,
**53 tables, 1,587 rows, 0 mismatches**, restored into `sahl_restore_check` on
the `test` branch and dropped afterwards. The dump was 503 KB.

### RPO and RTO

| | Value | What it rests on |
| --- | --- | --- |
| **RPO** (data we can lose) | **up to 6 hours** | Neon keeps a point-in-time history per project; on the current plan that window is 6 hours. Anything older than the window needs a dump. |
| **RPO with dumps** | **24 hours** | A weekly `pg_dump` kept off Neon is the backstop for "Neon lost the branch". Nothing outside Neon exists yet, so this is the honest number, not the target. |
| **RTO** (time to be back) | **30 minutes** | Restore the dump into a new database, point `DATABASE_URL` at it, redeploy. The rehearsal above took under two minutes for the data; the rest is the deploy and the checks. |

Both numbers are worse than a paid plan's and are written down so nobody plans
around a figure the project does not have.

### Growth and storage

The whole database is **66 MB** today, of which most is the image bytes in
`image_assets`. The free plan gives 0.5 GB per project, so the ceiling is close
enough to plan for:

| Table | What grows it | What keeps it bounded |
| --- | --- | --- |
| `image_assets` | provider uploads (max 3 MB each, capped per account) | a cap per account on uploads, and the retention script removes assets whose owner deleted them |
| `idempotency_keys` | every write that carries a key | 24 hours, then `scripts/retention.mjs` removes them |
| `ai_usage_logs`, `ai_messages`, `ai_conversations` | assistant use | 90 days in the retention script |
| `rate_limit_hits` | every throttled request | 24 hours in the retention script |
| `audit_logs`, `user_sessions`, `verification_codes` | normal traffic | the retention windows at the top of this file |

When the database passes **400 MB**, the next step is to move image bytes out of
Postgres into object storage, not to buy a bigger plan: they are the only rows
here that are large and immutable.

Two honest notes:

- The scratch is a **schema**, not a second database, because the Neon role the
  app runs as cannot create databases. The dump is an ordinary `pg_dump`, so on
  the day it is needed it restores into a fresh database the usual way:
  `psql "$NEW_DATABASE_URL" -f backup.sql`.
- The `pg_dump` on the machine must be at least the server's version. A Neon
  project on Postgres 18 needs `pg_dump` 18; point `PG_DUMP` at it when the one
  on `PATH` is older.

Neon also keeps its own point-in-time history for the project, which is the
first thing to reach for after a bad write.

## The database is changed by migrations

A deployed database is changed by `npm run -w apps/api db:deploy`
(`prisma migrate deploy`) and by nothing else. `db push` is for a scratch
database on a laptop, and `npm run db:push` still runs `scripts/db-drift.mjs`
first there: it prints what a push would do and refuses when the answer contains
a `DROP`. CI applies the migrations to a fresh Postgres on every push. See
`docs/database.md`, and `npm run -w apps/api db:baseline --apply` for the
one-time adoption of a database that was built with `db push`.

## The admin account the tests use

Tests act as an admin, but the address is not in the repository: it lives in the
gitignored `apps/api/.env` as `ADMIN_EMAIL`, or in the environment. CI seeds its
own admin as `admin@example.invalid`. A clone without `ADMIN_EMAIL` will run the
tests against that address and fail with "no record found", which is the honest
outcome.

## الأسرار في سكربتات مؤقتة (٢١ ديسمبر ٢٠٢٦)

الريبو ده عام. أي سطر بيتكتب في أي ملف بيتحفظ في التاريخ للأبد، وأي باسورد
بيتشاف في كومّت أو في لوج بيتغيّر فورًا.

**القواعد:**

- أي سكربت مؤقت (probe، سكرين شوت، تشغيل لمرة واحدة) **يقرا الأسرار من متغيرات
  البيئة** (`process.env`) أو من `apps/api/.env` المحلي، وعمره ما بيكتب إيميل
  وباسورد جوه السكربت نفسه.
- `.gitignore` بيستثني `*.tmp.mjs` و`probe*.mjs` و`shots*.mjs` و`tmp-*.mjs`.
  قبل أي `git add -A` اتأكد إن مفيش ملف مؤقت داخل.
- أي باسورد أو توكن يظهر في كومّت أو في لوج: **يتغيّر فورًا**، مش يتشال من الكومّت
  وبس.
- كلمة سر أدمن التطوير المحلي في `DEV_ADMIN_PASSWORD` داخل `apps/api/.env`
  (مش مرفوع). السكربتات اللي بتعمل جلسة اختبار تقراها من هناك.

**اللي حصل فعلًا:** سكربت `tmp-admin.mjs` كان فيه إيميل الأدمن وباسورد مكتوبين
صريح، واتدفع في كومّتات `1ceac7e` و`1ce205d` على الريبو العام. الباسورد ده كان
بيخص **قاعدة التطوير المحلية بس** — اتأكد إنه مش شغال على الإنتاج (الدخول على
`/api/v1/auth/login` رجّع 401)، فمفيش اختراق. الملفات اتشالت من الـhead، واتمسحت
من تاريخ الريبو بـ`git filter-branch` وforce-push، وباسورد التطوير اتغيّر
وجلساته اتلغت. باقي أثر واحد: GitHub لسه بيخدم الـobject القديم لو حد عارف
الـSHA بالظبط (`raw.githubusercontent.com/.../<old-sha>/tmp-admin.mjs`)، وده
بيختفي لما GitHub يعمل GC للـobjects اللي مالهاش مرجع — بيتأكد في المراجعة الجاية.

## التحقق بعد مسح التاريخ (٢١ ديسمبر ٢٠٢٦)

**GitHub بيفضل يخدم الـobjects القديمة بالـSHA.** بعد الـforce-push،
`raw.githubusercontent.com/<repo>/<old-sha>/tmp-admin.mjs` لسه بيرجّع 200 لو حد
عارف الـSHA القديم بالظبط، لأن الـobject بقى بلا مرجع بس لسه ما اتجمعش (GC).
`GET /repos/.../commits?path=tmp-admin.mjs` بيرجّع صفر، وتاريخ `main` نضيف.

**الحل الجذري مش المسح، هو تدوير أي سر ظهر.** أي سر اتكتب في كومّت بيتعامل
كأنه مكشوف للعامة من لحظة الدفع، حتى لو الملف اتمسح بعدها. المسح بينضّف
التاريخ، والتدوير هو اللي بيقفل الباب.

**الفروع:** بعد المسح فيه فرعين على الـremote: `main` و`preview/api-host`
(الفرع القديم بتاع إصلاح الـAPI، مدموج في `main` من `66b0a8d`، وفيه صفر كومّتات
بتلمس الملفات المؤقتة). مفيش PRs مفتوحة. أي working copy محلي عنده `main` بس.

## نقطة استرجاع قاعدة الإنتاج قبل تنضيف ٢٠ ديسمبر

**النتيجة: مفيش نقطة استرجاع قبل التنضيف. التنضيف مش قابل للرجوع.**

- فرع `production` في مشروع Neon `sahl` (id `aged-sound-09155178`): نافذة
  التاريخ **٦ ساعات** (خطة Neon الحالية). التنضيف حصل حوالي
  `2026-12-20T17:00Z`، والفحص ده اتعمل `2026-12-21T09:20Z` — أي بعدها بـ~١٦
  ساعة، فالنافذة عدّت.
- **مفيش snapshots خالص** على المشروع («No snapshots. No schedule set.»)،
  والجدولة محتاجة ترقية مدفوعة.
- الفرع التاني `test` (`br-wandering-mouse-b5n8r7fk`) اتعمل
  `2026-12-20 19:17:12` من `production`، وفيه **٢٢ حساب و١٩ عرض** — يعني حالة
  ما بعد التنضيف والزرع، مش الـ٢٠٥ حساب القديمة.
- مفيش dump محلي: سكربت `backup-restore-check.mjs` بيكتب الـdump في `/tmp`
  وبيمسحه بعد الاسترجاع التجريبي.

**اللي اتشال:** ~١٩٤ حساب من أصل ٢٠٥ (الباقي ١١)، بحسب اللي اتسجل وقت التنضيف
كانوا حسابات تجريبية أنشأتها الاختبارات (إيميلات بصيغة
`journey-…@example.invalid` و`…@example.invalid`). مش ممكن أتحقق من كده دلوقتي
لأنهم اتمسحوا ومفيش نسخة.

**الدرس:** أي عملية حذف على الإنتاج لازم تاخد snapshot قبلها. خطة Neon الحالية
بتدي ٦ ساعات بس، فالحل: snapshot يدوي (`Create snapshot`) قبل أي تنضيف، أو
`pg_dump` محفوظ بره `/tmp`.

## قرار: الطلب المتكرر

الطلبين المتطابقين = **طلبين مختلفين**، مش طلب واحد. السيرفر بيعتمد على هيدر
`Idempotency-Key` بس (الويب بيبعت واحد جديد لكل محاولة)، والمفاتيح بتنتهي بعد
يوم. حماية الضغط المزدوج مكانها **الواجهة**: زرار التأكيد بيتقفل ويورّي
تحميل بعد أول ضغطة، ومايتفتحش تاني غير لو الطلب رجع بخطأ. (قرار صاحب المشروع،
٢١ ديسمبر ٢٠٢٦.)

## الـAPI الإنتاجي نشر قديم مش من `main`

الـAPI اللي بيرد على `sahl-api-v2.vercel.app` **نشر قديم** ومش مبني من `main`
الحالي. مشروع `sahl-api-v2` على فيرسيل بيتبني كموقع ستاتيك (`root = apps/api` +
`outputDirectory: public`)، فأي معاينة بتخدم `public/` بس و`/api/*` بترجع 404 —
مفيش مدخل serverless. أول نشر كامل لازم يتأكد إن مدخل الـserverless شغال على
معاينة الأول قبل ما يروح production. المعاينات نفسها بقت شغالة (السقف اليومي
اتشال) وبتبني في ~٢٠ ثانية.

## توصيل نشر الـAPI: `apps/api` بيتثبّت لوحده

فيرسل بيثبّت `apps/api` لوحده من غير جذر الـmonorepo، فمرجع الـworkspace
`@sahl/shared` مش بيتلاقى هناك والتثبيت بيفشل. الحل اللي اتطبّق:

- نسخة من `packages/shared` جوه `apps/api/shared`، و`packages/shared` فضل هو
  المصدر: أي تعديل فيه بيتنسخ تاني بـ`cp -r packages/shared/src packages/shared/package.json packages/shared/tsconfig.json apps/api/shared/`.
- `apps/api/package.json`: `"@sahl/shared": "file:./shared"`.
- `apps/api/vercel.json`: `builds` + `routes` القديمة، مدخل واحد
  `api/index.js` بـ`@vercel/node`، وبيدخّل معاه `dist/**` و`prisma/**`
  و`node_modules/.prisma/client/**` و`node_modules/@prisma/client/**`.
- `apps/api/api/index.js` بيستورد `../dist/server.cjs`، والملف ده ناتج
  `npm run build:cjs`. **لازم يتبني قبل النشر**، وأي تعديل في الـAPI بعده
  محتاج إعادة بناء وإلا النشر بيشيل نسخة قديمة.

`dist/` في `.gitignore`، فـ`dist/server.cjs` متعمول له commit بالقوة عن قصد:
الـ`builds` القديمة مش بتشغّل `buildCommand`، فلو الملف مش موجود النشر بيفشل.

## الاختبارات بتكتب في قاعدة `test` مش في قاعدة التطوير

`npm test` بيشغّل اختبارات بتعمل صفوف حقيقية: تسجيل حساب، حجز مقعد، طلب أكل.
لو ده حصل في نفس القاعدة اللي بتتصور منها، لقطات الأدمن بتبان مليانة
`journey-…@example.invalid` — وده حصل فعلًا.

- للتشغيل على قاعدة الاختبار: `TEST_DATABASE_URL='<neon test branch url>' npm test`.
  السكربت بيمرّر نفس القاعدة للـAPI وللاختبارات.
- قاعدة الإنتاج اتفحصت ٢١ ديسمبر: **صفر** حساب `journey-*` أو `@example.invalid`
  أو `img-*` (١١ حساب حقيقي بس). الـ١٥ حساب التجريبي كانوا في قاعدة التطوير
  المحلية واتشالوا مع صفوفهم المرتبطة (طلبات، حجوزات، محلات اختبار).

## Fixed before the first real deploy

Two faults were found and fixed on 21 Dec, before any production deployment
carried them:

- **Every listing's detail page answered 422.** The public detail route only
  accepted alphanumeric ids, and the seeded demo listings carry hyphens
  (`demo-flat-club`), so no demo listing had a page. The id pattern now accepts
  hyphens.
- **Every signed-in request answered 500.** The schema declared
  `contactWhatsapp` and `whatsappVisible` on the driver profile, but the
  migration created them on the owner profile only. `/auth/me` failed for every
  account, which took the whole signed-in app down. Migration
  `20261221000200_driver_whatsapp` adds them.

Both are covered by the migration run in CI; a schema change and its migration
must land in the same commit.
