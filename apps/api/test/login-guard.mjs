/**
 * The password guard counts every failure, not just the ones this process saw.
 *
 * The count used to live in a Map inside the API, so on a deployment with more
 * than one instance each instance kept its own ten and an attacker who spread
 * the attempts never met the limit. The count lives in the database now, and a
 * refusal is written to the log.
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
const BASE = process.env.API_BASE ?? 'http://localhost:4000/api/v1';
const ORIGIN = 'http://localhost:5173';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`); process.exitCode = 1; }
};

const tag = randomUUID().slice(0, 8);
const email = `guard-${tag}@example.invalid`;
const key = `login:${email}`;
let userId = null;

/* Its own address per run: the limiter in front of the route counts per address,
   and a fixed one would carry the previous run's hits into this one. */
const IP = `198.51.${Math.floor(Math.random() * 200) + 10}.${Math.floor(Math.random() * 200) + 10}`;

async function attempt(password, ip = IP) {
  const response = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: ORIGIN,
      'x-forwarded-for': ip,
      'x-csrf-token': 'test-csrf',
      cookie: 'sahl_csrf=test-csrf',
    },
    body: JSON.stringify({ email, password }),
  });
  return response.status;
}

try {
  userId = (await prisma.user.create({
    data: {
      email, phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`,
      passwordHash: 'not-a-real-hash', fullName: 'حساب حماية', role: 'STUDENT', status: 'ACTIVE',
      phoneVerifiedAt: new Date(), emailVerifiedAt: new Date(),
    },
    select: { id: true },
  })).id;

  await prisma.$executeRaw`DELETE FROM rate_limit_hits WHERE key = ${key}`;

  const first = await attempt('wrong-password');
  check('a wrong password is refused', first === 401, String(first));
  const counted = Number((await prisma.$queryRaw`SELECT count(*)::bigint AS c FROM rate_limit_hits WHERE key = ${key}`)[0].c);
  check('and the failure is written down', counted === 1, String(counted));

  /* Nine more refusals: ten in total, which is the limit. */
  for (let index = 0; index < 9; index += 1) await attempt('wrong-password');
  const eleventh = await attempt('wrong-password');
  check('the eleventh attempt in the window is rate limited', eleventh === 429, String(eleventh));

  /* A row that is older than the window does not count, so a patient attacker
     does not keep an account locked out for ever. */
  await prisma.$executeRaw`UPDATE rate_limit_hits SET hit_at = now() - interval '20 minutes' WHERE key = ${key}`;
  /* A different address on purpose: the address-based limiter in front of the
     route would otherwise answer for the account guard, and the point here is
     the account's own count. */
  const afterWindow = await attempt('wrong-password', `198.51.${Math.floor(Math.random() * 200) + 10}.${Math.floor(Math.random() * 200) + 10}`);
  check('an attempt after the window starts the count again', afterWindow === 401, String(afterWindow));
} finally {
  await prisma.$executeRaw`DELETE FROM rate_limit_hits WHERE key = ${key}`.catch(() => {});
  if (userId) {
    await prisma.userSession.deleteMany({ where: { userId } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: userId } }).catch(() => {});
  }
  await prisma.$disconnect();
  console.log(`\nlogin guard: ${passed} checks passed; the test rows are removed.`);
}
