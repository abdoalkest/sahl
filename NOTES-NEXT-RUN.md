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
3. **GIT-01, branch protection.** The one item still open across both reports. It is a GitHub
   setting, not code: protecting `main` with "require status checks" (without forbidding direct
   pushes) keeps the current workflow and satisfies the audit.
4. `docs/audit-coverage.md` holds the final numbers: 104 items across both reports — 89 fixed,
   7 closed by the owner's decision, 1 that needs a lawyer, 6 not applicable, 1 open (GIT-01).
