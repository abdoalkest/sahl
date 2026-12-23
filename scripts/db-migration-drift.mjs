/**
 * The other half of the drift check.
 *
 * `db-drift.mjs` asks what a `db push` would do to the database, which catches a
 * column or an index that exists in the database but not in the schema. This one
 * asks the opposite question: given the migrations in the repository, does
 * building a database from them produce the schema in `schema.prisma`? A schema
 * change that never got a migration passes the first check and fails this one,
 * before it reaches main.
 *
 * The tables written by hand in SQL have no Prisma model on purpose, so the diff
 * always offers to drop them; that offer is not a finding. Everything else is.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = path.join(root, 'apps', 'api');
const migrations = path.join(apiDir, 'prisma', 'migrations');
const schema = path.join(apiDir, 'prisma', 'schema.prisma');

const shadow = process.env.SHADOW_DATABASE_URL;
if (!shadow) {
  console.error('SHADOW_DATABASE_URL is not set: the migrations need an empty database to be replayed into.');
  process.exit(2);
}

/* Prisma empties the shadow database every time it replays the migrations into
   it, so pointing this at the database you work in would wipe it. A shadow URL
   that names the same database as DATABASE_URL is refused before anything runs. */
const databaseName = (url) => {
  try {
    return new URL(url).pathname.replace(/^\//, '');
  } catch {
    return '';
  }
};
const working = process.env.DATABASE_URL ?? '';
if (working && databaseName(working) === databaseName(shadow)) {
  console.error(
    `SHADOW_DATABASE_URL points at "${databaseName(shadow)}", the same database as DATABASE_URL. ` +
      'Prisma empties the shadow database; use a separate empty one.',
  );
  process.exit(2);
}

let script = '';
try {
  script = execFileSync(
    'npx',
    [
      'prisma',
      'migrate',
      'diff',
      '--from-migrations',
      migrations,
      '--to-schema-datamodel',
      schema,
      '--shadow-database-url',
      shadow,
      '--script',
    ],
    { cwd: apiDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
} catch (error) {
  console.error('Could not replay the migrations into the shadow database.');
  console.error(error.stderr?.toString?.() ?? error.message);
  process.exit(2);
}

const RAW_SQL_TABLES = new Set([
  'rate_limit_hits',
  'rate_limit_counters',
  'idempotency_keys',
  'platform_pages',
  'contact_message_events',
]);

const ownedByHand = (line) => {
  const match = /(?:DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?"([^"]+)"|ALTER\s+TABLE\s+"([^"]+)")/i.exec(line);
  const table = match?.[1] ?? match?.[2];
  return table ? RAW_SQL_TABLES.has(table) : false;
};

const statements = script
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line.length > 0 && !line.startsWith('--'));

const findings = statements.filter((line) => !ownedByHand(line));

if (findings.length > 0) {
  console.error('The migrations do not build the schema. These changes are missing from prisma/migrations:');
  for (const line of findings) console.error(`  ${line}`);
  console.error('\nWrite the migration that makes the database match the schema, in the same commit as the schema change.');
  process.exit(1);
}

console.log('The migrations build the schema: nothing is missing.');
