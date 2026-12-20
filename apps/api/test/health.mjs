/**
 * Liveness and readiness (review, 20 Dec 2026).
 *
 * The uptime job used to grep `/health` for `"database":"configured"`, a value
 * the API never sends, so it could only ever fail. The fix is a real split:
 * `/health/live` says the process answered, `/health/ready` says the database
 * answered too and turns into a 503 when it does not.
 *
 * This file checks the running API, and then starts one more instance with no
 * DATABASE_URL at all to prove that readiness really fails when the database
 * is gone, instead of reporting a comfortable 200.
 */
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';

const BASE = process.env.API_BASE ?? 'http://localhost:4000/api/v1';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`); process.exitCode = 1; }
};

async function get(path) {
  const response = await fetch(`${BASE}${path}`, { headers: { accept: 'application/json' } });
  let body = null;
  try { body = await response.json(); } catch { body = null; }
  return { status: response.status, body: body?.data ?? body };
}

// --- the running API -------------------------------------------------------
{
  const live = await get('/health/live');
  check('live answers 200', live.status === 200, live.status);
  check('live reports ok', live.body?.status === 'ok', JSON.stringify(live.body));
  check('live says nothing about the database', live.body && !('database' in live.body), JSON.stringify(live.body));
  check('live carries the service and uptime', live.body?.service === 'sahl-api' && typeof live.body?.uptimeSeconds === 'number');

  const ready = await get('/health/ready');
  const connected = ready.body?.database === 'connected';
  check('ready answers 200 when the database answers', ready.status === 200, `${ready.status} ${JSON.stringify(ready.body)}`);
  check('ready reports the database as connected', connected, JSON.stringify(ready.body));
  check('ready reports ok', ready.body?.status === 'ok', JSON.stringify(ready.body));

  const legacy = await get('/health');
  check('the old endpoint still answers 200', legacy.status === 200, legacy.status);
  check('the old endpoint still reports the database', 'database' in (legacy.body ?? {}), JSON.stringify(legacy.body));
}

// --- a second instance with no database at all -----------------------------
{
  let env = '';
  try { env = readFileSync(new URL('../.env', import.meta.url), 'utf8'); } catch { env = ''; }
  const vars = {};
  for (const line of env.split('\n')) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match && match[1] !== 'DATABASE_URL' && match[1] !== 'DIRECT_URL') vars[match[1]] = match[2];
  }
  const port = '4111';
  const child = spawn('npx', ['tsx', 'src/index.ts'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { ...process.env, ...vars, PORT: port, NODE_ENV: 'development', DATABASE_URL: '', DIRECT_URL: '' },
    stdio: 'ignore',
    detached: true,
  });
  const childBase = `http://127.0.0.1:${port}/api/v1`;

  try {
    let up = false;
    for (let attempt = 0; attempt < 40 && !up; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      try {
        const response = await fetch(`${childBase}/health/live`);
        up = response.status === 200;
      } catch { up = false; }
    }
    check('a database-less instance starts and is live', up);

    if (up) {
      const ready = await fetch(`${childBase}/health/ready`);
      const body = await ready.json().catch(() => null);
      check('ready answers 503 with no database', ready.status === 503, ready.status);
      check('ready names the database as not configured', body?.data?.database === 'not_configured', JSON.stringify(body));
      const live = await fetch(`${childBase}/health/live`);
      check('live still answers 200 with no database', live.status === 200, live.status);
    }
  } finally {
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
  }
}

console.log(`\n${passed} checks passed`);
