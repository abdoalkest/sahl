/**
 * Adopt `prisma migrate` on a database that was built with `db push`
 * (review, 20 Dec 2026 — HIGH-DB-03).
 *
 * The production database already has the schema. Running `migrate deploy`
 * against it would try to apply `init` and fail, so the migrations that are
 * already represented in that database have to be marked as applied once:
 *
 *   node scripts/migrate-baseline.mjs            # say what it would do
 *   node scripts/migrate-baseline.mjs --apply    # mark them applied
 *
 * It never touches data and never runs a migration: it only records that the
 * history up to now is already in place. From then on, `migrate deploy` is the
 * only thing that changes a deployed database.
 */
import { readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const apply = process.argv.includes('--apply');
const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(here, '..', 'prisma', 'migrations');

const migrations = readdirSync(migrationsDir)
  .filter((name) => /^\d{14}_/.test(name))
  .sort();

console.log(`${migrations.length} migrations on disk`);
for (const name of migrations) console.log(`  ${name}`);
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
