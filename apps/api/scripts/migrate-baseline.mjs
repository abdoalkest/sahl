/**
 * Adopt `prisma migrate` on a database that was built with `db push`
 * (review, 20 Dec 2026 — HIGH-DB-03).
 *
 * The production database already has the schema. Running `migrate deploy`
 * against it would try to apply the baseline and fail, so the migrations that
 * are already represented in that database have to be marked as applied once:
 *
 *   node scripts/migrate-baseline.mjs            # say what it would do
 *   node scripts/migrate-baseline.mjs --apply    # mark them applied
 *
 * It never touches data and never runs a migration: it only records that the
 * history up to now is already in place. From then on, `migrate deploy` is the
 * only thing that changes a deployed database.
 *
 * It refuses to mark anything on a database that does not already have the
 * tables. Marking a baseline as applied on an empty database is the one way this
 * script could do real damage: the history would say the schema exists, every
 * later `migrate deploy` would skip it, and the first request would fail on a
 * missing table. If the schema is not there, the answer is `migrate deploy`, not
 * this script.
 */
import { readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

const apply = process.argv.includes('--apply');
const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(here, '..', 'prisma', 'migrations');

/** Tables the schema must already have before this script may record it. */
const EXPECTED_TABLES = ['users', 'restaurants', 'orders', 'ride_trips', 'properties', 'study_spots', 'verification_codes'];

const migrations = readdirSync(migrationsDir)
  .filter((name) => /^\d{14}_/.test(name))
  .sort();

const prisma = new PrismaClient();

async function existingTables() {
  const rows = await prisma.$queryRaw`
    SELECT table_name::text AS name FROM information_schema.tables WHERE table_schema = 'public'
  `;
  return new Set(rows.map((row) => row.name));
}

const tables = await existingTables();
const missing = EXPECTED_TABLES.filter((name) => !tables.has(name));
await prisma.$disconnect();

console.log(`${migrations.length} migrations on disk`);
for (const name of migrations) console.log(`  ${name}`);
console.log(`${tables.size} tables in the database`);

if (missing.length > 0) {
  console.log(`\nrefusing: this database is missing ${missing.join(', ')}.`);
  console.log('It was not built with `db push`, so there is nothing to adopt: run `prisma migrate deploy` instead.');
  process.exit(1);
}

if (!apply) {
  console.log('\nreporting only: pass --apply to mark them applied on the current DATABASE_URL');
  process.exit(0);
}

for (const name of migrations) {
  try {
    execFileSync('npx', ['prisma', 'migrate', 'resolve', '--applied', name], {
      cwd: path.join(here, '..'),
      stdio: 'pipe',
    });
    console.log(`  applied  ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.log(`  skipped  ${name} (${message.split('\n')[0].slice(0, 120)})`);
  }
}
