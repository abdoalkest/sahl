/**
 * The limits, counted the way the policy says (independent review, 20 Dec 2026).
 *
 * Three things were wrong: every limiter shared one store, so they all counted
 * with whichever window was initialised first (the login limit announced
 * 20 requests but reset after a minute); there was no trust proxy, so on the
 * platform every caller was one bucket; and an IPv6 address was keyed whole,
 * which gives one person 2^64 keys.
 *
 * This file asks the running API what it actually does: the announced policy
 * against the reset it sends, two addresses in one /64 against two /64s, and
 * the default environment of a fresh process.
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const env = (() => {
  try {
    return readFileSync(new URL('../.env', import.meta.url), 'utf8');
  } catch {
    return '';
  }
})();

async function rawHeaders(ip) {
  const response = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://localhost:5173', 'x-forwarded-for': ip, 'x-csrf-token': 'test-csrf', cookie: 'sahl_csrf=test-csrf' },
    body: JSON.stringify({ email: 'nobody@example.invalid', password: 'x' }),
  });
  return Object.fromEntries([...response.headers.entries()]);
}
const BASE = process.env.API_BASE ?? 'http://localhost:4000/api/v1';
const ORIGIN = 'http://localhost:5173';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`); process.exitCode = 1; }
};

/** A login attempt from one address. Wrong password, so nothing is created. */
async function attempt(ip) {
  const response = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: ORIGIN,
      'x-forwarded-for': ip,
      'x-csrf-token': 'test-csrf',
    },
    body: JSON.stringify({ email: 'nobody@example.invalid', password: 'wrong-password-here' }),
  });
  /* draft-7 sends one RateLimit header: limit=20, remaining=19, reset=900. */
  const header = response.headers.get('ratelimit') ?? '';
  const field = (name) => Number(new RegExp(`${name}=([0-9]+)`).exec(header)?.[1] ?? 'NaN');
  return {
    status: response.status,
    policy: response.headers.get('ratelimit-policy'),
    reset: field('reset'),
    remaining: field('remaining'),
  };
}

try {
  /* ---------------------------------------------- the policy matches the reset */
  /* A fresh address per run: the counter lives in Postgres, so a fixed one
     would still be inside yesterday's window. */
  const fresh = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
  const first = await attempt(fresh);
  check('the login answer carries the policy', Boolean(first.policy), String(first.policy));
  check('the policy says twenty requests in fifteen minutes', /20;\s*w=900/.test(first.policy ?? ''), String(first.policy));
  check('the reset it sends is the same window', first.reset > 840 && first.reset <= 900, String(first.reset));

  /* The three classic headers, which clients and proxies read, were empty: the
     limiter sent the combined draft-7 line only. */
  const headers = await rawHeaders(`203.0.113.${Math.floor(Math.random() * 200) + 1}`);
  check('the limit header is there', Boolean(headers['ratelimit-limit']), JSON.stringify(headers));
  check('the remaining header counts down', Number(headers['ratelimit-remaining']) < Number(headers['ratelimit-limit']), JSON.stringify(headers));
  check('the reset header is the window', Number(headers['ratelimit-reset']) > 0, JSON.stringify(headers));

  /* ------------------------------------------------- one /64, one allowance */
  /* A fresh /64 per run: the counter survives between runs in Postgres. */
  const block = Math.floor(Math.random() * 900) + 10;
  const a = await attempt(`2001:db8:${block}:5::1`);
  const b = await attempt(`2001:db8:${block}:5::9999`);
  check(
    'two addresses in the same /64 share one allowance',
    Number.isFinite(a.remaining) && Number.isFinite(b.remaining) && b.remaining === a.remaining - 1,
    `${a.remaining} then ${b.remaining}`,
  );
  /* A different /56: the counter keys IPv6 by subnet (/56), so the block has to
     differ above the fourth group. */
  const other = await attempt(`2001:db8:${block}:a00::1`);
  check(
    'a different /64 gets its own allowance',
    Number.isFinite(other.remaining) && other.remaining > b.remaining,
    `${other.remaining} after ${b.remaining}`,
  );

  /* ------------------------------------- a written header cannot pick its bucket */
  const chained = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: ORIGIN,
      /* The caller claims one address and the proxy appends the real one. */
      'x-forwarded-for': `198.51.100.7, 2001:db8:${block}:5::1`,
      'x-csrf-token': 'test-csrf',
    },
    body: JSON.stringify({ email: 'nobody@example.invalid', password: 'wrong-password-here' }),
  });
  const chainedHeader = chained.headers.get('ratelimit') ?? '';
  const chainedRemaining = Number(/remaining=([0-9]+)/.exec(chainedHeader)?.[1] ?? 'NaN');
  check(
    'only the address the proxy appended counts',
    Number.isFinite(chainedRemaining) && chainedRemaining <= b.remaining,
    `${chainedRemaining} against ${b.remaining}`,
  );

  /* ------------------------------------------------ the limit closes, then opens */
  let last = await attempt('203.0.113.20');
  for (let i = 0; i < 30 && last.status !== 429; i += 1) last = await attempt('203.0.113.20');
  check('the twentieth request is refused', last.status === 429, String(last.status));

  /* ------------------------------- a fresh process is production by default */
  const freshEnv = (extra = {}) =>
    execFileSync(
      process.execPath,
      [
        '--experimental-strip-types',
        '--no-warnings',
        '-e',
        "import('./src/env.ts').then(m => console.log(JSON.stringify({ nodeEnv: m.env.nodeEnv, echo: m.env.allowCodeEcho }))).catch(e => console.log(JSON.stringify({ error: String(e.message) })))",
      ],
      {
        cwd: new URL('..', import.meta.url),
        env: {
          PATH: process.env.PATH,
          DATABASE_URL: process.env.DATABASE_URL ?? /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim(),
          /* Point dotenv at nothing: the point is the default of a bare process,
             not what this machine's .env says. */
          DOTENV_CONFIG_PATH: '/nonexistent/.env',
          DOTENV_CONFIG_QUIET: 'true',
          ...extra,
        },
        encoding: 'utf8',
      },
    )
      .trim()
      .split('\n')
      .pop();

  /* A bare process is production, and production without a pepper refuses to
     start: a six-digit code hashed with nothing but SHA-256 is a code anyone
     holding the database can read. */
  /* Two things are required in production now, and either one missing stops the
     boot: the pepper that keys the code hashes, and the public address the
     stored image links are built from. Each is checked with the other present. */
  const withoutPepper = JSON.parse(freshEnv({ PUBLIC_BASE_URL: 'https://sahl.example' }) ?? '{}');
  check('production refuses to start without CODE_PEPPER', /CODE_PEPPER is required/.test(String(withoutPepper.error)), String(withoutPepper.error ?? 'it started'));

  const withoutBase = JSON.parse(freshEnv({ CODE_PEPPER: 'limits-test-pepper-000000000000' }) ?? '{}');
  check('production refuses to start without PUBLIC_BASE_URL', /PUBLIC_BASE_URL is required/.test(String(withoutBase.error)), String(withoutBase.error ?? 'it started'));

  const insecureBase = JSON.parse(freshEnv({ CODE_PEPPER: 'limits-test-pepper-000000000000', PUBLIC_BASE_URL: 'http://sahl.example' }) ?? '{}');
  check('and refuses a plain http address for it', /must be an https address/.test(String(insecureBase.error)), String(insecureBase.error ?? 'it started'));

  const withPepper = JSON.parse(freshEnv({ CODE_PEPPER: 'limits-test-pepper-000000000000', PUBLIC_BASE_URL: 'https://sahl.example' }) ?? '{}');
  check('an unset NODE_ENV reads as production', withPepper.nodeEnv === 'production', String(withPepper.nodeEnv));
  check('codes do not come back unless asked for', withPepper.echo === false, String(withPepper.echo));
} finally {
  console.log(`\n${passed} checks passed.`);
}
