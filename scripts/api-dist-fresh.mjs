/**
 * The API's build output is committed, because the deploy host builds the
 * function from `apps/api` with the legacy `builds` block, which never runs
 * `buildCommand`. A stale `dist/server.cjs` therefore ships old code with no
 * error anywhere (22 Dec 2026: the new home counters sat in the source and the
 * deployed bundle still answered 6/6/6).
 *
 * This check fails when any API source is newer than the committed bundle, so
 * the suite catches it instead of the next deploy.
 */
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundle = path.join(root, 'apps', 'api', 'dist', 'server.cjs');
const sources = [
  path.join(root, 'apps', 'api', 'src'),
  path.join(root, 'apps', 'api', 'prisma'),
  path.join(root, 'apps', 'api', 'shared'),
  path.join(root, 'packages', 'shared', 'src'),
];

function newest(target) {
  const stat = statSync(target);
  if (!stat.isDirectory()) return stat.mtimeMs;
  return readdirSync(target).reduce((latest, name) => Math.max(latest, newest(path.join(target, name))), stat.mtimeMs);
}

let bundleTime;
try {
  bundleTime = statSync(bundle).mtimeMs;
} catch {
  console.error('\u001b[31mapps/api/dist/server.cjs is missing.\u001b[0m Run: npm run build:cjs -w apps/api');
  process.exit(1);
}

const latest = sources.reduce((time, target) => {
  try {
    return Math.max(time, newest(target));
  } catch {
    return time;
  }
}, 0);

if (latest > bundleTime + 1000) {
  console.error(
    '\u001b[31mapps/api/dist/server.cjs is older than the API source.\u001b[0m\n' +
      'The committed bundle is what gets deployed, so it would ship old code.\n' +
      'Run: npm run build:cjs -w apps/api  then commit apps/api/dist/server.cjs',
  );
  process.exit(1);
}
console.log('api dist is newer than its source');
