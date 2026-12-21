/**
 * One command for the whole suite: it starts the API, waits for it, runs every
 * test file in order, prints one line per file, and exits non-zero if any file
 * failed. The web app is checked by typecheck, lint and build, because its
 * behaviour is covered through the API tests rather than a browser in CI.
 */
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testDir = path.join(root, 'apps', 'api', 'test');
const PORT = Number(process.env.PORT ?? 4000);
/* The readiness endpoint, not the legacy one: it answers 503 when the database
   does not, so a green check here means the API can actually serve. */
const HEALTH = `http://127.0.0.1:${PORT}/api/v1/health/ready`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* The tests write real rows: a journey test registers an account, books a seat
   and orders food. Point them at the Neon `test` branch and the database you
   screenshot from stays clean (review, 21 Dec 2026). Without TEST_DATABASE_URL
   they use the same database the API uses, as before. */
const TEST_DB = process.env.TEST_DATABASE_URL?.trim();
const childEnv = TEST_DB ? { ...process.env, DATABASE_URL: TEST_DB } : process.env;
if (TEST_DB) console.log('tests are writing to TEST_DATABASE_URL');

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

/* The tests run against a real API and a real database. If one is already up,
   this uses it; otherwise it starts one and stops it at the end. */
let server = null;
if (!(await healthy())) {
  console.log('starting the API for the tests…');
  server = spawn('npm', ['run', '-w', 'apps/api', 'dev'], { cwd: root, stdio: 'ignore', env: childEnv });
  if (!(await waitForApi())) {
    console.error('the API did not come up; nothing was run');
    server.kill('SIGTERM');
    process.exit(1);
  }
}

const files = readdirSync(testDir)
  .filter((name) => name.endsWith('.mjs') && !name.endsWith('worker.mjs'))
  .sort();

const results = [];
for (const file of files) {
  const started = Date.now();
  const code = await run(process.execPath, [path.join(testDir, file)]);
  results.push({ file, code, seconds: ((Date.now() - started) / 1000).toFixed(1) });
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
const typecheck = await run('npm', ['run', '-w', 'apps/web', 'typecheck']);
const lint = await run('npm', ['run', '-w', 'apps/web', 'lint']);
const build = await run('npm', ['run', '-w', 'apps/web', 'build']);

if (server) server.kill('SIGTERM');

const failed = results.filter((row) => row.code !== 0);
console.log('\n──────────── test summary ────────────');
for (const row of results) {
  console.log(`${row.code === 0 ? 'ok  ' : 'FAIL'}  ${row.file.padEnd(30)} ${row.seconds}s`);
}
console.log(`${apiTypecheck === 0 ? 'ok  ' : 'FAIL'}  api typecheck`);
console.log(`${apiBuild === 0 ? 'ok  ' : 'FAIL'}  api build`);
console.log(`${images === 0 ? 'ok  ' : 'FAIL'}  web image variants`);
console.log(`${typecheck === 0 ? 'ok  ' : 'FAIL'}  web typecheck`);
console.log(`${lint === 0 ? 'ok  ' : 'FAIL'}  web lint`);
console.log(`${build === 0 ? 'ok  ' : 'FAIL'}  web build`);
console.log('──────────────────────────────────────');
console.log(`${results.length - failed.length}/${results.length} test files passed`);

if (failed.length > 0 || apiTypecheck !== 0 || apiBuild !== 0 || images !== 0 || typecheck !== 0 || lint !== 0 || build !== 0) process.exit(1);
