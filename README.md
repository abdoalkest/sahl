# SAHL | سهل

Student-life services for Tanta and Tanta University. Arabic is the default; English is available from the language switch. This is a foundation, not a launch or a live marketplace.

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

- `apps/web` contains the React/Vite storefront and the development-only design and dashboard previews.
- `apps/api` contains the Express API, Prisma schema and SQL migration.
- `packages/shared` holds the API contracts, roles, translations and independent workflow state definitions. The monorepo lets both apps update those contracts in one change while remaining independently runnable.

See [Design system](docs/design-system.md), [Decisions before launch](docs/decisions.md) and [Validation](docs/validation.md).
