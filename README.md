# SAHL | سهل

Student-life services for Tanta and Tanta University. Arabic is the default; English is available from the language switch. This is a foundation, not a launch or a live marketplace.

## See it running

The current build is at <https://sahl-ashen.vercel.app> (API health: <https://sahl-api-v2.vercel.app/api/v1/health>). Every listing on it is sample content, entered to show the platform working: the flats, the rides, the restaurant and the study spots belong to accounts created for the demonstration, not to real providers, and nothing there is a real booking or a real price from a real business. Sign in with any role and click through the dashboards to see the whole flow.

## Accounts

Registration and sign-in run against the database: four self-registerable roles, each with its own form, plus an admin account provisioned from the server. Sessions are database rows behind an HttpOnly cookie, email and phone confirmation use hashed single-use codes, and password reset ends every existing session. Confirmation and recovery codes go out through a mail provider (Brevo's HTTP API, `EMAIL_API_KEY` and `EMAIL_FROM`); when those are unset, development shows the code on the confirmation screen and logs it instead, and production refuses to echo it. There is no SMS path at all: every code — confirming the email, confirming the mobile, choosing a new password — goes to the address on the account, and the mobile number is contact data that the desk can confirm by hand.

## Run it

Use Node 22.12+ and npm. From the repository root:

```sh
npm ci
npm run db:generate
npm run dev
```

Run `npm run dev:web` or `npm run dev:api` to run either app separately. Web: `http://localhost:5173`. API: `http://localhost:4000/api/v1/health`. `npm run typecheck` and `npm run build` check all three workspaces and build the two apps.

The API can run without a database. It reports that state and does not invent inventory. For a database test, set `DATABASE_URL` in an untracked `apps/api/.env` or a secret manager. Use the direct connection to a dedicated SAHL development database for migrations; review the target and use `npm run db:deploy --workspace @sahl/api`. Set the pooled SAHL URL for runtime. Do not use VERA credentials or run `migrate dev` against production. Do not store private documents until the protection and retention workflow is implemented.

## Layout

- `apps/web` contains the React/Vite storefront, the account screens, and the five role dashboards behind sign-in. The design-system page at `/design` is development-only.
- `apps/api` contains the Express API, Prisma schema and SQL migration.
- `packages/shared` holds the API contracts, roles, translations and independent workflow state definitions. The monorepo lets both apps update those contracts in one change while remaining independently runnable.

See [Design system](docs/design-system.md), [Decisions before launch](docs/decisions.md) and [Validation](docs/validation.md).
