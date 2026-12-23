/**
 * Proves a backup can be restored.
 *
 * It takes a real `pg_dump` of the public schema, restores it into a scratch
 * schema beside the live one, and then compares every table: same number of
 * rows, same content fingerprint. The scratch schema is dropped at the end, so
 * the live data is never touched.
 *
 * The scratch is a schema rather than a second database because the Neon role
 * the app runs as is not allowed to create databases; a schema is the smallest
 * separate place the same test can run in. The dump itself is a plain `pg_dump`,
 * so it can be restored into a fresh database on the day it is needed.
 *
 *   node scripts/backup-restore-check.mjs [--keep]
 *
 * PG_DUMP and PSQL point at the client binaries when they are not on PATH.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const env = (() => {
  try {
    return readFileSync(new URL('../apps/api/.env', import.meta.url), 'utf8');
  } catch {
    return '';
  }
})();
const raw = process.env.DATABASE_URL ?? /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
if (!raw) {
  console.error('No DATABASE_URL.');
  process.exit(2);
}
/* The pooled host cannot hold a session open long enough for a dump. */
const url = raw.replace('-pooler', '');
const PG_DUMP = process.env.PG_DUMP ?? 'pg_dump';
const PSQL = process.env.PSQL ?? 'psql';
const SCRATCH = 'restore_check';
const keep = process.argv.includes('--keep');
const dumpFile = `/tmp/sahl-backup-${Date.now()}.sql`;

const run = (bin, args, options = {}) =>
  execFileSync(bin, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options });

const psql = (sql) => run(PSQL, [url, '-Atq', '-c', sql]);

try {
  run(PG_DUMP, [url, '--no-owner', '--no-acl', '--no-tablespaces', '--schema=public', '-f', dumpFile]);
  const size = Number(run('stat', ['-c', '%s', dumpFile]).trim());
  console.log(`Backup written: ${dumpFile} (${Math.round(size / 1024)} KB)`);

  psql(`drop schema if exists ${SCRATCH} cascade`);
  psql(`create schema ${SCRATCH}`);

  /* The dump names the live schema everywhere; the scratch schema is the only
     change; the statements that create or re-own the `public` schema itself are
     dropped because it already exists. */
  const sql = readFileSync(dumpFile, 'utf8')
    .replace(/^CREATE SCHEMA public;$/gm, '')
    .replace(/^COMMENT ON SCHEMA public .*$/gm, '')
    .replace(/^ALTER SCHEMA public OWNER TO .*$/gm, '')
    .replace(/public\./g, `${SCRATCH}.`);
  writeFileSync(`${dumpFile}.scratch.sql`, sql);
  try {
    run(PSQL, [url, '-q', '-f', `${dumpFile}.scratch.sql`]);
  } catch (error) {
    /* "type already exists" is expected: enum types are shared by the whole
       database, not owned by a schema. Anything else is a real failure. */
    const text = `${error.stderr ?? ''}`;
    const unexpected = text.split('\n').filter((line) => line.includes('ERROR') && !line.includes('already exists'));
    if (unexpected.length > 0) throw new Error(unexpected.join('\n'));
  }

  const tables = psql(
    `select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1`,
  )
    .trim()
    .split('\n')
    .filter(Boolean);

  let mismatched = 0;
  let rows = 0;
  for (const table of tables) {
    const fingerprint = (schema) =>
      psql(
        `select count(*)::text || ':' || coalesce(md5(string_agg(t::text, '|' order by t::text)), 'empty') from ${schema}."${table}" t`,
      ).trim();
    const live = fingerprint('public');
    const restored = fingerprint(SCRATCH);
    rows += Number(live.split(':')[0]);
    if (live !== restored) {
      mismatched += 1;
      console.log(`  DIFFERS ${table}: live ${live} / restored ${restored}`);
    }
  }

  console.log(`${tables.length} tables, ${rows} rows: ${tables.length - mismatched} identical, ${mismatched} different.`);
  if (mismatched > 0) process.exitCode = 1;
  else console.log('The backup restores to the same database it came from.');
} finally {
  if (!keep) {
    psql(`drop schema if exists ${SCRATCH} cascade`).toString();
    rmSync(dumpFile, { force: true });
    rmSync(`${dumpFile}.scratch.sql`, { force: true });
  }
}
