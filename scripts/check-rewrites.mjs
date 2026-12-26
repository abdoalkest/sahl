/**
 * Every screen the app can open must survive a hard refresh on the host, and a
 * path the app does not know must stay a real 404.
 *
 * The web app is a static build behind rewrites in vercel.json. Two failures
 * came out of the deploy reviews: a route the app renders but the host does not
 * rewrite answers 404 on refresh, and a blanket catch-all answers 200 with the
 * app's "not found" screen, which is wrong for search engines and monitors.
 * So the list stays explicit, and this fails if a route is missing from it.
 */
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../apps/web/src/app/App.tsx', import.meta.url), 'utf8');
const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));

const pageRules = config.rewrites.filter((rule) => rule.destination === '/index.html');
if (pageRules.some((rule) => rule.source === '/(.*)' || rule.source === '/:path*')) {
  console.error('vercel.json has a catch-all rewrite: an unknown path would answer 200 instead of 404.');
  process.exit(1);
}

const toPattern = (source) =>
  new RegExp(`^${source.replace(/:[A-Za-z_]+/g, '[^/]+').replace(/\//g, '\\/')}$`);
const patterns = pageRules.map((rule) => toPattern(rule.source));

const declared = [...app.matchAll(/path=(?:"([^"]+)"|\{`([^`]+)`\})/g)].map((m) => m[1] ?? m[2]);
/* Route families the app builds from a list: each member is its own page. */
const FAMILIES = {
  '${page}': ['about', 'services', 'faq', 'contact', 'privacy', 'terms', 'refunds', 'transport-policy', 'payment-policy', 'ai'],
  '${service}': ['offers', 'transport', 'housing', 'study-spots'],
  '${kind}': ['requests', 'bookings', 'orders', 'discounts', 'places'],
};

const routes = new Set();
for (const path of declared) {
  if (!path.startsWith('/')) continue;
  if (path.includes('/:id') && path.includes('${service}')) {
    for (const service of FAMILIES['${service}']) routes.add(`/${service}/sample`);
    continue;
  }
  const family = Object.keys(FAMILIES).find((token) => path === `/${token}` || path.endsWith(`/${token}`));
  if (family) {
    const prefix = path.slice(0, path.length - family.length - 1);
    for (const member of FAMILIES[family]) routes.add(`${prefix}/${member}`);
    continue;
  }
  routes.add(path.replace(/\/:id$/, '/sample'));
}

const missing = [...routes].filter((path) => !patterns.some((re) => re.test(path)));
const unknownPath = '/zzz-no-such-page';
const unknownLeaks = patterns.some((re) => re.test(unknownPath));

if (missing.length) {
  console.error('Routes with no rewrite on the host:\n' + missing.map((p) => `  ${p}`).join('\n'));
  process.exit(1);
}
if (unknownLeaks) {
  console.error(`A path the app does not know (${unknownPath}) is rewritten: it must answer 404.`);
  process.exit(1);
}
console.log(`rewrites ok: ${routes.size} app routes covered, unknown paths stay 404`);
