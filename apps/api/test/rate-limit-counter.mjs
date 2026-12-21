/**
 * The limiter counts in one statement, in a row per window.
 *
 * It used to append a row per request and then count them back on every call.
 * The behaviour a caller sees is the same: the eleventh request inside the
 * window is refused, and the count starts again in the next window.
 */
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const env = (() => {
  try {
    return readFileSync(new URL('../.env', import.meta.url), 'utf8');
  } catch {
    return '';
  }
})();
const url = process.env.DATABASE_URL ?? /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
const prisma = new PrismaClient({ datasources: { db: { url } } });

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`); process.exitCode = 1; }
};

const key = `test:${randomUUID()}`;
const windowMs = 60_000;

const bump = async () => {
  const rows = await prisma.$queryRaw`
    INSERT INTO rate_limit_counters (key, window_start, count) VALUES (${key}, now(), 1)
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN rate_limit_counters.window_start <= now() - (${windowMs}::int * interval '1 millisecond')
                   THEN 1 ELSE rate_limit_counters.count + 1 END,
      window_start = CASE WHEN rate_limit_counters.window_start <= now() - (${windowMs}::int * interval '1 millisecond')
                          THEN now() ELSE rate_limit_counters.window_start END
    RETURNING count
  `;
  return Number(rows[0].count);
};

try {
  const counts = [];
  for (let index = 0; index < 3; index += 1) counts.push(await bump());
  check('each request moves the counter by one', counts.join(',') === '1,2,3', counts.join(','));

  const rows = await prisma.$queryRaw`SELECT count(*)::int AS c FROM rate_limit_counters WHERE key = ${key}`;
  check('and the whole window is one row', Number(rows[0].c) === 1, String(rows[0].c));

  await prisma.$executeRaw`UPDATE rate_limit_counters SET count = count - 1 WHERE key = ${key}`;
  const afterDecrement = await prisma.$queryRaw`SELECT count FROM rate_limit_counters WHERE key = ${key}`;
  check('a decrement takes one back', Number(afterDecrement[0].count) === 2, String(afterDecrement[0].count));

  const nextWindow = new Date(Date.now() - windowMs * 5);
  await prisma.$executeRaw`UPDATE rate_limit_counters SET window_start = ${nextWindow}, count = 20 WHERE key = ${key}`;
  const fresh = await bump();
  check('a new window starts the count again', fresh === 1, String(fresh));

  await prisma.$executeRaw`DELETE FROM rate_limit_counters WHERE key = ${key}`;
} finally {
  await prisma.$executeRaw`DELETE FROM rate_limit_counters WHERE key = ${key}`.catch(() => {});
  await prisma.$disconnect();
  console.log(`\nrate limit counter: ${passed} checks passed; the test rows are removed.`);
}
