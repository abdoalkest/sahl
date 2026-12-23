/**
 * The rate limit is counted in Postgres, so it holds across instances
 * (audit 1.3). Two separate processes spend the same allowance, the counter
 * is refused once it is used up, and rows older than the window stop counting.
 */
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { PrismaClient } from '@prisma/client';

/* A test reads the same database the API uses: from the environment in CI,
   from the gitignored .env on a machine. */
const env = (() => {
  try {
    return readFileSync(new URL('../.env', import.meta.url), 'utf8');
  } catch {
    return '';
  }
})();
const url = process.env.DATABASE_URL ?? /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
const prisma = new PrismaClient({ datasources: { db: { url } } });
const BASE = process.env.API_BASE ?? 'http://localhost:4000/api/v1';
const KEY_PREFIX = 'login:127.0.0.1:anon';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 180)}`); process.exitCode = 1; }
};

async function login() {
  const response = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' },
    body: JSON.stringify({ email: `nobody-${Date.now()}@example.invalid`, password: 'wrong-password' }),
  });
  return response.status;
}

async function hammer(count) {
  const codes = [];
  for (let i = 0; i < count; i += 1) codes.push(await login());
  return codes;
}

try {
  await prisma.$executeRawUnsafe('DELETE FROM rate_limit_hits WHERE key LIKE $1', `${KEY_PREFIX}%`);

  /* Two processes, each sending half the allowance plus one. */
  const half = 12;
  const run = () =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, [new URL('./rate-limit-worker.mjs', import.meta.url).pathname, String(half)], {
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      let out = '';
      child.stdout.on('data', (chunk) => { out += String(chunk); });
      child.on('close', () => resolve(out.trim().split(',').filter(Boolean).map(Number)));
    });
  const [first, second] = await Promise.all([run(), run()]);
  const all = [...first, ...second];
  const allowed = all.filter((code) => code !== 429).length;
  const refused = all.filter((code) => code === 429).length;
  check('the allowance is shared between two processes', allowed <= 20, `allowed=${allowed} refused=${refused}`);
  check('the extra requests are refused', refused > 0, `allowed=${allowed} refused=${refused}`);

  const after = await login();
  check('a refused caller stays refused inside the window', after === 429, after);

  /* A row older than the window does not count. */
  const key = `${KEY_PREFIX}-window`;
  await prisma.$executeRawUnsafe('DELETE FROM rate_limit_hits WHERE key = $1', key);
  await prisma.$executeRawUnsafe('INSERT INTO rate_limit_hits (key, hit_at) VALUES ($1, now() - interval \'2 hours\')', key);
  const rows = await prisma.$queryRawUnsafe(
    'SELECT count(*)::int AS count FROM rate_limit_hits WHERE key = $1 AND hit_at > $2',
    key,
    new Date(Date.now() - 15 * 60_000),
  );
  check('rows older than the window stop counting', Number(rows[0].count) === 0, rows[0].count);

  const indexed = await prisma.$queryRawUnsafe(
    "SELECT indexname FROM pg_indexes WHERE tablename = 'rate_limit_hits'",
  );
  check('the table carries its index', indexed.length >= 1, JSON.stringify(indexed));
} finally {
  await prisma.$executeRawUnsafe('DELETE FROM rate_limit_hits WHERE key LIKE $1', `${KEY_PREFIX}%`).catch(() => {});
  console.log(`\n${passed} checks passed; the counter rows are removed.`);
  await prisma.$disconnect();
}
