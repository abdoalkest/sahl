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

- `npm test` runs 31 files through `scripts/test-all.mjs` (API + web typecheck, lint, build).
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

## Open

1. **Resend / email key.** The Brevo key could not be read out of the vault (a vault value is
   never readable), the Brevo key created for this project was deleted, and Resend's sign-up
   ended at a captcha or at Google's device check ("tap Yes on your phone"). No email has been
   sent yet. The code path is finished; what is missing is one key in `apps/api/.env` or in the
   host's environment. The vault has an entry "Resend (SAHL mail)" whose password never took,
   because that account already existed with a different one.
2. **Deploy.** Not done, by instruction. When it happens: point the API project's root at
   `apps/api`, then check `/api/v1/public/cafes` (200) and `/api/v1/nothing-here` (404).
3. `docs/audit-coverage.md` holds the final numbers: 72 items — 61 fixed, 4 closed by the owner's
   decision, 1 that needs a lawyer, 6 not applicable, none partial, none open.
