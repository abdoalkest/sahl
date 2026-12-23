## The reviewer's ten findings (21 Dec, 23:51)

Done and pushed: 1 (guard on `/provider/restaurants`), 2 (one open request per
kind), 3 (`idempotency_keys.expires_at` is a migration), 4 (db-drift stops on any
drop and any column type change), 5 (a draft unit cannot start a chat; twenty
messages a minute per account), 6 (the failed-login log carries a hash, no
`accountExists`; retention covers `rate_limit_counters`).

**Still open:**
- 7 **Web idempotency is nominal**: the client makes a new key per attempt, so a
  retry after a dropped network call is a second order. Generate the key once at
  the start of the operation and keep it across retries.
- 8 **Preview writes are real rows**: an admin preview creates a real order with
  no mark that separates it from a customer's. Add a flag.
- 9 **`ratelimit-*` headers come back empty**: the client cannot see what is left.
- 10 The dead `driver_profiles.contactWhatsapp/whatsappVisible` columns stay for
  the driver work.

Then the owner's big batch: verification gate (done), driver card (done), owner
adds a unit (create/edit/images/visibility exist, delete added), student choices
after sign-in, rating only after a completed trip, complaints by text or voice,
AI support that escalates to a human, full admin powers.

## Done: the three medium items (21 Dec, 23:31)

Last pushed commit `bc22b84`, CI run 50901599678 green.

- An owner with more than one shop works on the shop the request names
  (`/provider/restaurants` lists them; the desk shows a switch). Test:
  `apps/api/test/provider-two-shops.mjs`, 11 checks.
- The password guard counts in `rate_limit_hits` and logs every refusal.
  Test: `apps/api/test/login-guard.mjs`, 4 checks.
- The rate limiter is one row per key counted in one atomic statement, with the
  window starting at the first hit. Test: `apps/api/test/rate-limit-counter.mjs`,
  4 checks. A fixed-window version failed `limits.mjs` in CI because the reset
  time moved to a clock boundary; that is why the window belongs to the key.
- The tables written by hand are a migration now, CI checks they exist, and
  `db-drift.mjs` knows them so it stops offering to drop them.

**Next:** the remaining feature items (ب٨–ب١٦) and the release checklist before
any deploy: a restorable backup, an upgrade rehearsal on a disposable database,
and proof the serverless entry point works. No deploy without the owner's word.

## Where the work stands (21 Dec, 22:53)

Pushed and green: `da381dc` (WhatsApp button by the panel title, review hint from
the right) and `7f5876a` (the four hand-written tables are a migration now, and
CI checks they exist after `migrate deploy`). The housing page has one panel with
an intent switch, a gallery, a reviews block on one edge and a chat with bubbles.

**The remaining متوسطات, in the order to do them:**

1. **An owner with more than one shop.** The provider routes take the first
   restaurant by `createdAt asc`: `provider.offers.routes.ts:32`,
   `provider.dashboard.routes.ts:406/526/600/662`. They need a shop the request
   names, checked against the owner's own shops, and the provider UI needs a
   shop switcher.
2. **The login attempt counter lives in a Map** — per instance and unbounded.
   Move it into the database, and log the failed attempts.
3. **The rate-limit design** — `lib/rate-limit.ts:45-62` does an INSERT plus a
   `count(*)` on every request; decide whether that is acceptable or whether the
   window should be a bucket row with an atomic update.

The parent wants **one message when these are done**, with the last pushed
commit, the CI run id and its conclusion. No running commentary on hashes.

## Rules from the parent (17:11)

**No amend on unpushed commits.** One new commit per step, push immediately, and
report once: last pushed commit + run number + status. No chains of hash updates.

## FIRST: push three commits

`99c3f9e`, `79aa497` and `e9dda4e` are committed on `main` locally and **not pushed**. Push
them before anything else, confirm CI green, then continue.

- `99c3f9e` — the public detail id pattern accepts hyphens (every demo listing
  answered 422 before), the missing driver-profile WhatsApp columns (migration
  `20261221000200_driver_whatsapp`; without it every signed-in request returned
  500), and the housing panel as a card with content-width buttons.
- `79aa497` — the listing page leads with a gallery, then title/area/price, then
  the facts as chips; `docs/operations.md` records the two pre-deploy fixes.

Also owed: delete the probe accounts `shot-…@example.invalid` from the dev DB.

**Dev-server note:** the Vite dev server kept serving the old module after files
were edited from a script. Restart it (`pkill -f vite`, `rm -rf
apps/web/node_modules/.vite`, `npm run -w apps/web dev`) before trusting any
screenshot.

- `e9dda4e` — the back link, the 4:3 phone photo, the 3x2 facts grid and the
  reviews block as one right-aligned column. **Not visually verified yet.**

**Still open on the listing page:** the chat needs bubbles with a pinned
composer; the input radius should be fixed in the site's primitives
(`.sahl-input` / `.sahl-select`), with a before/after screenshot of another page
to prove nothing else broke; the demo listing `demo-flat-club` is named "شقة
عائلية" while its text says a group of students and unfurnished — fix the seed.

## FIRST: push 003aae3

`003aae3` is committed on `main` locally and **not pushed**. Push it before anything
else, confirm CI, then continue.

It carries: the public detail id pattern now accepts the hyphens the seeded demo
listings use (every demo listing answered 422 before), the missing
driver-profile WhatsApp columns (a migration; without it every signed-in request
returned 500), and the housing actions panel as a card with content-width
buttons.

Also owed: delete the probe accounts `shot-…@example.invalid` from the dev DB.

# State after the 20 December audit round

## Live

- Web: https://sahl-ashen.vercel.app (Vite, root `vercel.json` proxies `/api/v1` to the API)
- API: https://sahl-api-v2.vercel.app — **root directory must be `apps/api`**. It used to be
  `deploy/api`, and that path was deleted from the repository (its bundle was committed by
  hand). The API project builds itself now: `npm run build:cjs` writes `apps/api/dist/server.cjs`
  and `apps/api/api/index.js` imports it.
- Neon project `sahl`, database `sahl_app`; the connection string lives only in the gitignored
  `apps/api/.env`.
- The live API is **older than `main`**. `/api/v1/public/cafes` answers 401 in production
  because that build predates the route and predates the fix that lets an unknown path answer
  404. It resolves with the next deploy of the current code.

## What the code does now

- `npm test` runs 38 files through `scripts/test-all.mjs` (API and web typecheck, API build, web lint and build).
  `npm run test:e2e` runs the Playwright journey separately, and CI runs both.
- CI (`.github/workflows/ci.yml`) is green on `main`. It seeds a fresh database with
  `scripts/ci-seed.mjs`: an admin, two verified shops with live offers, a verified driver with a
  published ride, and a published flat. Every write there is an upsert, so a rerun changes nothing.
- Verification: a confirmed **email** is enough for a student to book or order. The **mobile** is
  required only for drivers and place owners, and the admin desk confirms it by hand — there is no
  free SMS route in Egypt, and nothing pretends otherwise.
- Transactional email: `apps/api/src/lib/mailer.ts` posts to Brevo's HTTP API, in the account's
  language, with a five-codes-an-hour limit per account. It sends nothing until `EMAIL_API_KEY`
  and `EMAIL_FROM` are set; the API then reports `delivered: false` instead of pretending.
- Limits: one store per limiter, one bucket per caller (`trust proxy 1`), IPv6 keyed by subnet,
  `NODE_ENV` defaults to production, and codes come back in a response only with
  `ALLOW_CODE_ECHO=true` (development and tests only).

## Environment variables (Vercel, project `sahl-api-v2`)

Set on the dashboard. Values live only in Vercel; none are written in this repo.

- `EMAIL_API_KEY` — Production **and** Preview. Secret. Rotated 20 Dec 2026; the value exists in
  Vercel and nowhere else. Brevo account `abdoalkest1@gmail.com`, key name `SAHL`, full access.
- `EMAIL_FROM` — Production **and** Preview. `abdoalkest1@gmail.com`, the only active sender in
  the Brevo account (the sender named «سهل» is still inactive, so mail leaves from the
  `brevosend.com` rewrite of this address).
- `DATABASE_URL` — Production and Preview.
- `CORS_ORIGINS` — Production only.

Sending was proved end to end on 20 Dec 2026 17:42 local: a password-reset code went through
`apps/api` -> `lib/mailer.ts` -> Brevo and landed in `abdoalkest1@gmail.com` (Brevo logged the
request; the message is in the inbox). The run used the key from the process environment only;
nothing was written to `.env`.

## Open

1. **Preview deployment.** Blocked by Vercel's free cap of 100 deployments per day
   (`api-deployments-free-per-day`); it resets after 24h. Everything else is ready: the API
   project's root is `apps/api`, `apps/api/vercel.json` has `outputDirectory: "public"` with a
   `public/robots.txt` so `STATIC_BUILD_NO_OUT_DIR` cannot come back, and the Ignored Build Step
   on all three projects is `if [ "$VERCEL_ENV" = "production" ]; then exit 0; else exit 1; fi`
   (production skipped, previews built). The fix lives on branch `preview/api-host` (commit
   `df1cb32`) and is **not** on `main`.
   Preview URLs sit behind Vercel Authentication, so a plain `curl` gets a 302; test from a
   signed-in browser session. The branch itself was merged into `main` in `66b0a8d`; what is
   still missing is a preview deployment to look at.
2. **Deploy.** Not done, by instruction. When it happens: point the API project's root at
   `apps/api`, then check `/api/v1/public/cafes` (200) and `/api/v1/nothing-here` (404).
3. **GIT-01, branch protection — done.** `main` now requires the `check` status (GitHub Actions)
   before merging, with pull requests and bypass left open so direct pushes still work.
4. `docs/audit-coverage.md` holds the final numbers: 104 items across both reports — 90 fixed,
   7 closed by the owner's decision, 1 that needs a lawyer, 6 not applicable, none open.

## Acceptance criteria for the next features (owner's limits, 21 Dec 2026 03:16)

Set by the owner before the rides / housing / verification work is built. These are
requirements, not suggestions, and each one changes what the API may return.

1. **Driver licence.** A student sees the driver's **photo**, a **«موثّق» badge**, and the
   **car (model and plate)** — never the licence image and never its number. The original
   documents stay for the reviewers and admins only and must not appear in any public API
   response. The public ride payload therefore carries: driver photo URL, verified flag, car
   make/model/plate. No `licenceUrl`, no `licenceNumber`, no document id.
2. **Owner's WhatsApp.** The button on a housing page uses a business number the **owner
   switched on for display** (a field he turns on himself), not the number collected during
   verification and not the account's phone. Two columns: the verified contact kept private,
   and a separate `whatsappPublic` + `whatsappVisible` the owner controls. The public API
   returns the number only when the owner turned it on.
3. **«عندي عربية» / «عندي سكن» are requests.** They submit a request to the admin, approved
   server-side — not a self-service role switch. A student cannot publish a ride or a unit
   before that approval exists, and the publish endpoint enforces it (not only the UI).
4. **Admin preview mode.** Isolated and written to the audit log, and it must not be confused
   with provider identity: previewing as a provider must not make the admin account an actual
   owner, and must not write rows in the provider's name.
5. **Voice complaints.** Audio upload with a bounded size and duration, the file type checked
   server-side, and stored privately (not on a public URL).

## Where the admin nav work stands (checked 21 Dec 2026 03:35)

- `/admin` is not a route; the desk is `/dashboard/admin`, and `/admin` answers the
  404 page. A redirect is worth adding for people who type it.
- `DashboardShell` already has a sidebar, a "back to the site" link and a `PreviewBar`.
- Preview mode already exists and is honest: `apps/api/src/modules/dashboard/preview.routes.ts`
  parks the admin's own session, issues a **separate** session with `previewRole: 'STUDENT'`
  and its own CSRF token, and writes both start and end to the audit log with the admin as
  the actor. The admin's user row keeps role ADMIN — the preview does not turn the account
  into anything.
- So the missing half of ب١٠ is: the **site header on the dashboard** (so an admin can move
  between the site and the desk without going back to `/`), and the **role switcher** beyond
  STUDENT. For a PROPERTY_OWNER or DRIVER preview, writes must stay off: those are the roles
  where a preview row would look like a real listing or a real ride published in the admin's
  name. Plan: preview roles read-only except STUDENT, and say so in the preview bar.

## Where the owner batch stands (22 Dec, 00:20)

Done and pushed: verification gate (`0c45399`), driver photo + plate on ride
records (`3d4839a`), AI escalation to a human in the same chat (`0b65b5e`),
voice complaints (`25ff59c`), and the three student choices (`b7a3e7c`:
`POST /me/options`, `GET /me/options`, `GET /admin/options`,
`POST /admin/options/:id/decision`, `StudentChoices.tsx` on the student page,
`test/student-options.mjs` 12 checks). The whole review batch 1-9 is in too.

Left in the batch:

5. Rating opens only after a completed trip and shows on the driver's page.
   The gate is already there (`reviews.routes.ts:88` 403s anything without a
   COMPLETED booking/order/stay). Missing: a public read of a driver's reviews
   (a `GET /public/drivers/:id/reviews` or the rides module's driver payload
   carrying `rating`, `ratingCount`, last three reviews) and the driver card on
   the ride page rendering them, plus the rating control on a finished ride.
8. Full admin powers review: what the desk can still not do.

Also: the student choices page has not been looked at in a browser yet
(screenshot needed at 390 and desktop), and CI run for `b7a3e7c` is
50912680361 - it was in_progress when this run ended.

Push pattern is unchanged (temp GitHub token made and deleted per push, temp
numbers up to 133 used).

## Item 8: what the desk has, and what it does not (22 Dec 00:45)

Exists: verifications (`/admin/verifications`, decision + reason), offers
(`/admin/offers` list, patch, delete), complaints (`/admin/complaints`,
decision, audio, transcript), AI escalations (`/admin/ai/escalations`,
reply), student options (`/admin/options`, decision), reviews
(`/admin/reviews`, hide/publish), cafe codes (`cafeAdminRouter`), pages
(`/admin/pages`), overview, inbox, admin preview (flagged + audited), phone
list.

Missing, and this is the work:
1. User management: no `GET /admin/users` (search by name/phone/email,
   filter by role and status), no suspend with a reason, no reactivate, no
   role change. Suspend must write an `auditLog` row (actor, target, reason,
   time) and must not let an admin suspend himself or the last admin.
2. Content moderation: an admin cannot unpublish a bad housing unit or cancel
   a published trip from the desk (only the owner can). Needs
   `POST /admin/properties/:id/status` and `POST /admin/trips/:id/cancel`,
   both audited, both notifying the owner.
3. Check that every admin decision route writes `auditLog` with actor and
   time; fix the ones that do not.
Test: `apps/api/test/admin-powers.mjs`.

Note: the dev database on Neon was rebuilt from the migrations at 00:40 after a
shadow-database run reset it; all 13 migrations applied and the API is healthy.
Any local dev account used for screenshots has to be made again.

## The batch is closed (22 Dec 01:14)

Every item on the owner's list is done and main is green at `6be09ac`
(runs 50922176214, 50920494590, 50919071082 all success).

Admin powers: `GET /admin/users` (search + role/status filter),
`POST /admin/users/:id/suspend` (reason required, sessions ended, the person is
told), `/reactivate`, `/role`, `POST /admin/properties/:id/status`,
`POST /admin/trips/:id/cancel` (cancels the bookings and tells every rider and
the driver). All audited; self-suspend and last-admin removal refused.
`test/admin-powers.mjs` 20 checks.

CI now also replays the migrations into a shadow database and compares the
result with schema.prisma (`scripts/db-migration-drift.mjs`), and refuses a
shadow URL that names the same database as DATABASE_URL.

Screenshots: /downloads/shots/choices-{desktop,mobile}.png and
driver-star-{desktop,mobile}.png. The car colour on a ride page now reads
through VEHICLE_COLOR (أبيض, not WHITE).

Open, waiting on the owner (do not re-ask): the offer-code row on the public
offer page, and the suspended driver seeing a generic message instead of being
told he is suspended.

## After the reviewer's seven (22 Dec 01:38)

Pushed and green: 9dcc501 (run 50925086991) and 0b65613 (run 50926428225).
Done: owner cannot undo a desk suspension (properties.suspendedBy), cancelled
rides close their payments, driver average is an aggregate over every published
review, approving a student option moves the role, voice notes check their
container signature and measure their own length, a desk reply is marked as a
human's and writes a notification, idempotency_keys has a Prisma model. Small
ones too: options status filter 400, conditional decision, reactivate refuses a
deleted account.

Left on purpose: ogg/mp3 have no server-side duration reader (client length is
used and capped); the assistant has no chat screen in the web yet, so fromDesk
has no visible home beyond the notification.

## The push, the morning the code arrives — REVISED: a branch, never main

Nothing here has been run yet. There is **no git remote** in this clone today,
so the first command adds one. 34 commits sit on `main` after `42def70`, the
last commit that reached GitHub.

The owner's decision (22 Dec, 06:07): never push `main`, because a push to main
may deploy production through Vercel. Push the same commits to a branch instead,
open a pull request to start CI, and do not merge.

There is no named remote in this clone and the setup blocks adding one, so the
push goes to an explicit URL.

```
cd /workspace/sahl
git status --short                       # expect nothing
git ls-remote https://github.com/abdoalkest/sahl.git refs/heads/main
# on 22 Dec 06:08 that printed 90928d8, which is an ancestor of HEAD:
# 37 commits ahead, nothing on the remote that is missing here. Re-check it.
git push https://github.com/abdoalkest/sahl.git HEAD:refs/heads/work/dec22-full-walkthrough
gh run list --branch work/dec22-full-walkthrough --limit 1 --json databaseId,status,conclusion,headSha
gh run watch <databaseId> --exit-status
gh pr create --base main --head work/dec22-full-walkthrough --title "..." --body "..."   # opens CI, do not merge
```

Rules for that push:
- Every commit goes up as it is, in order. No amend, no rebase, no squash, no
  force. If the push is rejected as non-fast-forward, stop and report; do not
  force anything.
- After the push: wait for CI and report the run id and the conclusion. Nothing
  else.
- No deploy, no migration against the production database, no `--showcase`
  there, and no Vercel action of any kind.

What CI will run (`.github/workflows/ci.yml`, job `check`): schema onto a
Postgres 16 service, `db-drift`, the migrations replay, the runtime tables,
`scripts/ci-seed.mjs`, typecheck, lint, both builds, `npm test` (which now runs
`prisma/seed-fixtures.mjs` itself), then Playwright and the browser journey.

`vercel.json` in the repository root builds `@sahl/web` to `apps/web/dist` and
rewrites `/api/v1/*` to `https://sahl-api-v2.vercel.app/api/v1/*`, and
`api/index.js` is the serverless entry that loads `apps/api/dist/server.cjs`.
That is how the two live projects are wired, so a push to `main` is expected to
start a production deploy of the web project unless its Git integration is
switched off in the Vercel dashboard. That setting cannot be read from here.

## 22 Dec, late — where the build stands (7f2d68e)

Shipped and bundled from `333e744`: chunk-reload + section boundary, one-click
decision reasons, dash header on a phone, `/ai/ask` fast path, one photo per
listing (seed writes flats 18 / study 18 / cars 20 / offers 36 distinct), the
student bar (mark, six places, search, EN/عربي), English by default, and the ops
panel scoped to its own section.

Next, in the owner's order:
1. Any **critical** finding from the independent security review, before features.
2. Student profile rebuilt and short; after sign-in land on the home page, not
   the profile. Sections: account, requests, bookings, saved, wallet, reports,
   verification (with document upload).
3. Admin endpoints audit line by line (IDOR pass done: bookings/orders/housing
   scope by studentId, provider routes by profile id, `shopFor` checks owner).
4. Admin lists that do not exist yet: study spots, businesses, orders — no API
   at all today, so each needs an endpoint before a panel.
5. Housing review queue before publishing (owner-approved units only).
6. Shop/spot page: map link, whatsapp/phone/email, «اطلب من سهل» and «اطلب من
   واتساب المحل», with a prefilled message carrying the site-issued discount code;
   guests are asked to sign in first.
7. Footer: five columns in one row on desktop, 2+3 on a phone.
8. Ride card: show the car photo (now in `vehicles.photoUrl`) with a clean
   fallback, and check the card at 390.

Open question put to the parent: admin MFA is bypassed entirely
(`middleware/mfa.ts:37`) — offer was to require a second step for role change,
MFA reset and password change of another account only.

### Still open after c83f96e
- Payment data model is in the schema (`PaymentPolicy`, `commissionRate`,
  `Payment.proofUrl/commissionAmount/merchantNet`, `AWAITING_REVIEW`,
  `VODAFONE_CASH/INSTAPAY/CARD`) with **no migration and no code using it**.
  Generate the migration when the flow is built, and name it to the parent
  before any deploy.
- Vodafone Cash / InstaPay flow: number shown, receipt upload, order becomes
  `AWAITING_REVIEW`, admin queue confirms to `PAID`; `PREPAID_REQUIRED` orders do
  not start until paid. Card stays behind `PAYMENTS_CARD_ENABLED=false`.
- Commission ledger per shop (total, commission, net, order count), admin sees
  all, a shop sees only its own.
- Shop profile (35): cover, rating, order count, best sellers, opening hours,
  place, order buttons — a designed page, not a table of numbers.
- Still from earlier: student profile short and rebuilt, land on home after
  sign-in, admin lists for study spots/businesses/orders, housing review queue,
  footer five columns in one row, ride card photo at 390.
