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

## Before any push

    npm run db:drift     # what would a push change?
    npm run db:push      # refuses to run if the answer contains a DROP

`scripts/db-drift.mjs` asks Prisma for the script a push would run and stops
when that script would drop a table or a column. A clean database prints
"Schema and database agree: nothing to push."

## Adding a column

1. Add the field to the model in `schema.prisma`, with `@map` and `@db.Timestamptz(6)`
   when the column is a timestamp, so the names and types match the database.
2. Run `npx prisma db push` from `apps/api`, or `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`
   by hand and then `npm run db:drift` to confirm the two agree.
3. Run `npx prisma generate` so the client knows the field.

A column added to the database but not to the schema is drift, and drift is what
turns a routine push into a data loss.
