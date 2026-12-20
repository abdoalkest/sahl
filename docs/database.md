# Database

Postgres on Neon. The project is `sahl`, the database is `sahl_app`, and the
only connection string lives in the gitignored `apps/api/.env`.

## The schema is the source of truth, and it has to match

Prisma's `db push` makes the database match `apps/api/prisma/schema.prisma`.
That is convenient, and it is also how a table nobody declared gets deleted:
push sees a table the schema does not know about and drops it, rows and all.

So the schema declares **every** table in the database, including the four the
API writes with raw SQL because a single Prisma query cannot express them:

| Table | Why it is not a normal Prisma model |
| --- | --- |
| `idempotency_keys` | The insert and the read must be one atomic step, so it is written by hand in `src/lib/idempotency.ts`. |
| `rate_limit_hits` | A counting table, written by hand in `src/lib/rate-limit.ts`. It has no primary key, so the model is `@@ignore`d: it is declared only so a push can never drop it. |
| `platform_pages` | Read and written by the content routes with SQL. |
| `contact_message_events` | The inbox timeline, written by the inbox routes with SQL. |

## Migrations, not pushes (review, 20 Dec 2026 — HIGH-DB-03)

A deployed database is changed by `prisma migrate deploy` and by nothing else.
`db push` is for a scratch database on a laptop: it compares the schema to the
database and applies whatever it likes, with no history and no way back.

- **The history is not complete yet.** The bilingual columns and the preview
  session table were applied to the deployed database with `db push` and never
  written as a migration, so a database built from `migrations/` alone is
  missing them. Until the history is squared (one generated baseline that
  carries every constraint the old migrations wrote), CI builds its test
  database with `db push` and this switch stays the last step.
- `apps/api/prisma/migrations/` holds the history, one directory per change.
- `npm run -w apps/api db:deploy` applies it. The CI job runs this against a
  fresh Postgres on every push, so a migration that does not apply is caught
  before it reaches anyone.
- The database that was built with `db push` has to adopt the history once:
  `npm run -w apps/api db:baseline --apply` marks the migrations already
  represented there as applied. It writes to `_prisma_migrations` only.
- After that, a new column is a new migration: `npx prisma migrate dev --name
  the_change` in `apps/api`, which writes the SQL and applies it locally.

## On a scratch database, before any push

    npm run db:drift     # what would a push change?
    npm run db:push      # refuses to run if the answer contains a DROP

`scripts/db-drift.mjs` asks Prisma for the script a push would run and stops
when that script would drop a table or a column. A clean database prints
"Schema and database agree: nothing to push."

## Adding a column

1. Add the field to the model in `schema.prisma`, with `@map` and `@db.Timestamptz(6)`
   when the column is a timestamp, so the names and types match the database.
2. `npx prisma migrate dev --name the_change` in `apps/api`: it writes the SQL
   into `prisma/migrations/` and applies it to the local database.
3. Run `npx prisma generate` so the client knows the field.

A column added to the database but not to the schema is drift, and drift is what
turns a routine push into a data loss.
