/**
 * No link in the app may point at a page the app does not have.
 *
 * A hard refresh on a missing route is a 404 for the host, and a link that goes
 * nowhere is the same mistake one click earlier. This reads every internal
 * `to` and `href` in the tree and checks it against the routes App.tsx
 * declares, so a dead link fails the suite instead of being found by hand
 * (deploy review, 25 Dec 2026).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'apps', 'web', 'src');

const walk = (dir) =>
  readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });

const files = walk(srcDir).filter((file) => /\.(tsx?|ts)$/.test(file) && !file.includes('.test.'));

const app = readFileSync(join(srcDir, 'app', 'App.tsx'), 'utf8');
const declared = [...app.matchAll(/path=(?:"([^"]+)"|\{`([^`]+)`\})/g)]
  .map((m) => m[1] ?? m[2])
  /* "*" is the app's own not-found screen, not a destination a link may use. */
  .filter((route) => route.startsWith('/'));

const FAMILIES = {
  '/${page}': ['/about', '/services', '/faq', '/contact', '/privacy', '/terms', '/refunds', '/transport-policy', '/payment-policy', '/ai'],
  '/${service}': ['/offers', '/transport', '/housing', '/study-spots'],
  '/${service}/:id': ['/offers/:id', '/transport/:id', '/housing/:id', '/study-spots/:id'],
  '/dashboard/student/${kind}': ['/dashboard/student/requests', '/dashboard/student/bookings', '/dashboard/student/orders', '/dashboard/student/discounts', '/dashboard/student/places'],
};

const patterns = [];
for (const route of declared) {
  const family = FAMILIES[route];
  if (family) {
    for (const member of family) patterns.push(member.replace(/:[A-Za-z_]+/g, ':param'));
    continue;
  }
  patterns.push(route.replace(/:[A-Za-z_]+/g, ':param'));
}

const toRegex = (route) => new RegExp(`^${route.replace(/:[A-Za-z_]+/g, '[^/]+').replace(/\//g, '\\/')}$`);
const routeRegexes = patterns.map(toRegex);

const targets = new Map();
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(/(?:\bto=|\bhref=)(?:"([^"]*)"|\{`([^`]*)`\}|\{'([^']*)'\})/g)) {
    const raw = match[1] ?? match[2] ?? match[3] ?? '';
    if (!raw.startsWith('/')) continue;
    if (raw.includes('${')) continue;
    const clean = raw.split('?')[0].split('#')[0] || '/';
    if (!targets.has(clean)) targets.set(clean, path.relative(root, file));
  }
}

const broken = [...targets].filter(([target]) => {
  const concrete = target.replace(/\/[^/]+$/, '/x');
  return !routeRegexes.some((re) => re.test(target) || re.test(concrete));
});

if (broken.length) {
  console.error('Links pointing at no page:\n' + broken.map(([t, f]) => `  ${t}  (${f})`).join('\n'));
  process.exit(1);
}
console.log(`links ok: ${targets.size} internal targets all resolve to a route`);
