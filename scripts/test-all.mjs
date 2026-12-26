/**
 * One command for the whole suite: it starts the API, waits for it, runs every
 * test file in order, prints one line per file, and exits non-zero if any file
 * failed. The web app is checked by typecheck, lint and build, because its
 * behaviour is covered through the API tests rather than a browser in CI.
 */
import { spawn } from 'node:child_process';
import net from 'node:net';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testDir = path.join(root, 'apps', 'api', 'test');
/* The suite must measure the API it starts. It used to reuse anything already
   answering on the port, so a dev server pointed at another database made every
   session in the tests unknown: 401s that looked like broken code (22 Dec 2026).
   Now it takes a port that is actually free and always starts its own API. */
let PORT = Number(process.env.PORT ?? 4000);
function portIsFree(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '127.0.0.1');
  });
}

let picked = false;
for (let step = 0; step < 12 && !picked; step += 1) {
  if (await portIsFree(PORT + step)) {
    if (step > 0) console.log(`port ${PORT} is taken; the suite uses ${PORT + step}`);
    PORT += step;
    picked = true;
  }
}
if (!picked) {
  console.error(`\u001b[31mNo free port near ${PORT}.\u001b[0m The suite will not measure a server it did not start.`);
  process.exit(1);
}

/* The readiness endpoint, not the legacy one: it answers 503 when the database
   does not, so a green check here means the API can actually serve. */
const HEALTH = `http://127.0.0.1:${PORT}/api/v1/health/ready`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* The tests write real rows: a journey test registers an account, books a seat
   and orders food. Point them at the Neon `test` branch and the database you
   screenshot from stays clean (review, 21 Dec 2026). Without TEST_DATABASE_URL
   they use the same database the API uses, as before. */
/* Cheap checks that need no database and no server, run before anything that
   does: a missing rewrite or a missing label is a one-line failure here rather
   than a 404 or a raw enum found on the live site (deploy review, 25 Dec 2026). */
for (const script of ['check-rewrites.mjs', 'check-labels.mjs', 'check-links.mjs']) {
  const run = spawn(process.execPath, [path.join(root, 'scripts', script)], { stdio: 'inherit' });
  const code = await new Promise((resolve) => run.once('exit', resolve));
  if (code !== 0) {
    console.error(`\u001b[31m${script} failed.\u001b[0m`);
    process.exit(1);
  }
}

const TEST_DB = process.env.TEST_DATABASE_URL?.trim();
/* The tests write real rows. Without a separate test database they write into
   whatever database the API uses, which on a working machine is the database
   behind the live site. That is not a warning, it is a stop. */
if (!TEST_DB) {
  console.error(
    '\u001b[31mThe suite refuses to run without TEST_DATABASE_URL.\u001b[0m\n' +
      'It writes real rows, and without a test database it would write them into\n' +
      'the database the API is pointed at. Set it, for example:\n' +
      '  TEST_DATABASE_URL=postgresql://…/sahl_test npm test',
  );
  process.exit(1);
}
/* A fresh clone has no .env, and the API refuses to start in production without
   a public address and a code pepper — right for a host, useless for a suite:
   the run stopped with "the API did not come up; nothing was run" (review,
   22 Dec 2026). The suite starts its own API as a test server, with the values
   the tests need, unless the environment already names its own. */
const childEnv = {
  ...process.env,
  NODE_ENV: 'test',
  DATABASE_URL: TEST_DB,
  PORT: String(PORT),
  API_BASE: `http://127.0.0.1:${PORT}/api/v1`,
  PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL ?? `http://127.0.0.1:${PORT}`,
  CODE_PEPPER: process.env.CODE_PEPPER ?? 'test-code-pepper-0123456789abcdef',
  MFA_ENCRYPTION_KEY: process.env.MFA_ENCRYPTION_KEY ?? 'test-envelope-key-0001',
  ALLOW_CODE_ECHO: process.env.ALLOW_CODE_ECHO ?? 'true',
};
console.log('tests are writing to TEST_DATABASE_URL');
console.log(`the suite starts its own API on port ${PORT}`);

async function healthy() {
  try {
    const response = await fetch(HEALTH);
    return response.ok;
  } catch {
    return false;
  }
}

async function waitForApi(timeoutMs = 60_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await healthy()) return true;
    await sleep(500);
  }
  return false;
}

function run(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: root, stdio: 'inherit', env: childEnv });
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

/* A file that exits zero without checking anything is not a passing test: two
   of them sat in this list and made the count look better than it was. The
   output is captured so the number of checks can be counted, then printed. */
function runCounting(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: childEnv });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.on('exit', (code) => {
      process.stdout.write(output);
      const checks = (output.match(/^\s*ok\s/gm) ?? []).length;
      resolve({ code: code ?? 1, checks });
    });
  });
}

/* Files in the test folder that are helpers or workers, not tests: they are
   imported by the tests or spawned by them, and assert nothing themselves. */
const NOT_A_TEST = new Map([
  ['admin-email.mjs', 'a helper the tests import for the admin address'],
  ['rate-limit-worker.mjs', 'a worker the rate-limit tests spawn'],
]);

/* The tests run against a real API and a real database, and it is always this
   process that starts that API. */
if (await healthy()) {
  console.error(`\u001b[31mSomething is already answering on port ${PORT}.\u001b[0m That is not the suite's server.`);
  process.exit(1);
}
console.log('starting the API for the tests…');
const server = spawn('npm', ['run', '-w', 'apps/api', 'dev'], { cwd: root, stdio: 'ignore', env: childEnv });
if (!(await waitForApi())) {
  console.error('the API did not come up; nothing was run');
  server.kill('SIGTERM');
  process.exit(1);
}

/* The tests read rows they never create: the approved offer, the live unit, the
   verified driver. On a database built from the migrations those rows are not
   there, so eighteen files stop with "No record was found". The fixture seeder
   puts exactly those rows in place, under fixed ids, and is safe to run twice.
   If it refuses, the tests that need the rows still fail loudly below. */
/* The committed API bundle is what the deploy host serves, so a stale one has
   to fail here rather than in production. */
const distFresh = await run(process.execPath, [path.join(root, 'scripts', 'api-dist-fresh.mjs')]);
if (distFresh !== 0) console.log('the committed API bundle is stale; the deploy would ship old code');

const seeded = await run(process.execPath, [path.join(root, 'apps', 'api', 'prisma', 'seed-fixtures.mjs')]);
if (seeded !== 0) console.log('fixtures were not seeded; the tests that read them will fail');

const allFiles = readdirSync(testDir).filter((name) => name.endsWith('.mjs')).sort();
const files = allFiles.filter((name) => !NOT_A_TEST.has(name));
for (const [name, why] of NOT_A_TEST) {
  if (allFiles.includes(name)) console.log(`skipped ${name}: ${why}`);
}

const results = [];
for (const file of files) {
  const started = Date.now();
  const { code, checks } = await runCounting(process.execPath, [path.join(testDir, file)]);
  if (code === 0 && checks === 0) {
    console.log(`FAIL ${file}: it exited zero without checking anything`);
  }
  results.push({ file, code: code === 0 && checks === 0 ? 1 : code, checks, seconds: ((Date.now() - started) / 1000).toFixed(1) });
}

/* The API gets the same treatment the CI job gives it: a typecheck and a real
   build, not only the tests (review, 20 Dec 2026 — QA-01). */
console.log('\n— api —');
const apiTypecheck = await run('npm', ['run', '-w', 'apps/api', 'typecheck']);
const apiBuild = await run('npm', ['run', '-w', 'apps/api', 'build']);

console.log('\n— web —');
/* Static check, no browser needed: every srcSet variant imageProps() will ask
   for has to exist, or the card renders a broken image. */
const images = await run(process.execPath, [path.join(root, 'apps', 'web', 'test', 'image-variants.mjs')]);
const idempotency = await run(process.execPath, [path.join(root, 'apps', 'web', 'test', 'idempotency-keys.mjs')]);
const fieldErrors = await run(process.execPath, [path.join(root, 'apps', 'web', 'test', 'field-errors.mjs')]);
const typecheck = await run('npm', ['run', '-w', 'apps/web', 'typecheck']);
const lint = await run('npm', ['run', '-w', 'apps/web', 'lint']);
const build = await run('npm', ['run', '-w', 'apps/web', 'build']);

if (server) server.kill('SIGTERM');

const failed = results.filter((row) => row.code !== 0);
console.log('\n──────────── test summary ────────────');
for (const row of results) {
  console.log(`${row.code === 0 ? 'ok  ' : 'FAIL'}  ${row.file.padEnd(30)} ${String(row.checks).padStart(4)} checks ${row.seconds}s`);
}
console.log(`${apiTypecheck === 0 ? 'ok  ' : 'FAIL'}  api typecheck`);
console.log(`${apiBuild === 0 ? 'ok  ' : 'FAIL'}  api build`);
console.log(`${images === 0 ? 'ok  ' : 'FAIL'}  web image variants`);
console.log(`${idempotency === 0 ? 'ok  ' : 'FAIL'}  web idempotency keys`);
console.log(`${fieldErrors === 0 ? 'ok  ' : 'FAIL'}  web field errors`);
console.log(`${typecheck === 0 ? 'ok  ' : 'FAIL'}  web typecheck`);
console.log(`${lint === 0 ? 'ok  ' : 'FAIL'}  web lint`);
console.log(`${build === 0 ? 'ok  ' : 'FAIL'}  web build`);
console.log('──────────────────────────────────────');
const totalChecks = results.reduce((sum, row) => sum + row.checks, 0);
console.log(`${results.length - failed.length}/${results.length} test files passed, ${totalChecks} checks in total`);

if (failed.length > 0 || apiTypecheck !== 0 || apiBuild !== 0 || images !== 0 || idempotency !== 0 || fieldErrors !== 0 || typecheck !== 0 || lint !== 0 || build !== 0) process.exit(1);
