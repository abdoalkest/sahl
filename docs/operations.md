# Operations

The things that run on a schedule or on a bad day. Everything here is free: no
paid service, no dashboard the project does not already have.

## Audit log and sign-in retention

| What | Kept | Why |
| --- | --- | --- |
| Admin and business events in `audit_logs` | 24 months | Long enough to answer "who changed this" across a full year and the one after it. |
| Sign-in events (`LOGIN*`, `AUTH*`, `SESSION*`, `SIGN_IN*`, `LOGOUT*`) | 90 days | Enough to investigate a suspicious sign-in without keeping sign-in history forever. |
| `user_sessions` rows | 90 days past expiry | The session itself expires in days; the record of it is what is kept. |
| `verification_codes` | 90 days past expiry | Expired codes prove nothing after that. |

    npm run retention:dry    # what would go
    npm run retention        # remove it

The script is `scripts/audit-retention.mjs`, and `apps/api/test/retention.mjs`
proves both windows on rows the test owns. Nothing else is touched: orders,
bookings, complaints and the audit trail of who did what are business records.

Run it monthly, or when the log table starts to feel heavy. It is safe to run
twice.

## Backup and restore

    npm run backup:check

This takes a real `pg_dump` of the live database, restores it into a scratch
schema beside the live one, and compares every table: row count and a content
fingerprint. The scratch schema is dropped at the end. The last run: **53 tables,
1181 rows, all identical**.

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
