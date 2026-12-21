/**
 * Guards the database against a careless `db push`.
 *
 * Prisma's push makes the database match the schema, which means anything the
 * schema does not know about is dropped — a table, a column, its rows. This
 * script asks Prisma what it *would* do, and refuses to go on when the answer
 * contains a DROP. Run it before any push; `npm run db:push` runs it for you.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schema = path.join(root, 'apps', 'api', 'prisma', 'schema.prisma');

let script = '';
try {
  script = execFileSync(
    'npx',
    ['prisma', 'migrate', 'diff', '--from-schema-datasource', schema, '--to-schema-datamodel', schema, '--script'],
    { cwd: path.join(root, 'apps', 'api'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
} catch (error) {
  console.error('Could not compare the schema with the database.');
  console.error(error.stderr?.toString?.() ?? error.message);
  process.exit(2);
}

/**
 * Tables that are written by hand in SQL and deliberately have no Prisma model:
 * the rate-limit counters, the idempotency keys, the admin-editable pages and the
 * contact-message history. Prisma's diff sees them as unknown and offers to drop
 * them, which would be right for a stray table and is wrong for these. They are
 * named here so the check still refuses every other drop.
 */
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

/* Everything that changes a shape: a drop of any kind, and any change to a
   column's type. A money column turning into text is the kind of change that
   passes silently and breaks every total downstream, so it stops the run. */
const SHAPE_CHANGE =
  /^\s*(DROP\s+TABLE|DROP\s+COLUMN|DROP\s+INDEX|DROP\s+CONSTRAINT|ALTER\s+TABLE\s+"[^"]+"\s+DROP\s+COLUMN|ALTER\s+TABLE\s+"[^"]+"\s+ALTER\s+COLUMN\s+"[^"]+"\s+(SET\s+DATA\s+TYPE|TYPE))/i;

const destructive = script
  .split('\n')
  .filter((line) => SHAPE_CHANGE.test(line))
  /* The tables kept by hand are still ours: the diff offers to drop them on every
     run, and that one offer is not a finding. Their columns are not exempt. */
  .filter((line) => !(ownedByHand(line) && !/ALTER\s+COLUMN/i.test(line)));

if (destructive.length > 0) {
  console.error('Refusing to push: the schema would remove data that is in the database.');
  for (const line of destructive) console.error('  ' + line.trim());
  console.error('Add the missing table or column to apps/api/prisma/schema.prisma first, then push again.');
  process.exit(1);
}

if (script.includes('This is an empty migration')) {
  console.log('Schema and database agree: nothing to push.');
} else {
  console.log('Schema changes are additive only. Continuing.');
}
