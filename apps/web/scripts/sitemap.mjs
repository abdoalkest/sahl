/**
 * The sitemap, written at build time from the live catalogue.
 *
 * A hand-written list of eleven pages was all a crawler ever saw: no flat, no
 * ride, no dish, no study spot. This asks the API for the published rows and
 * writes one <url> per listing, so the pages that exist are the pages that are
 * offered (owner, 23 Dec 2026).
 */
import { writeFileSync } from 'node:fs';

const SITE = process.env.SAHL_SITE_URL ?? 'https://sahl-ashen.vercel.app';
const API = process.env.SAHL_API_URL ?? 'https://sahl-api-v2.vercel.app';

const STATIC = [
  ['/', '1.0', 'daily'],
  ['/services', '0.9', 'weekly'],
  ['/housing', '0.9', 'daily'],
  ['/transport', '0.9', 'daily'],
  ['/offers', '0.9', 'daily'],
  ['/study-spots', '0.8', 'daily'],
  ['/cafes', '0.8', 'daily'],
  ['/about', '0.5', 'monthly'],
  ['/faq', '0.5', 'monthly'],
  ['/contact', '0.5', 'monthly'],
  ['/privacy', '0.3', 'yearly'],
  ['/terms', '0.3', 'yearly'],
  ['/refunds', '0.3', 'yearly'],
  ['/transport-policy', '0.3', 'yearly'],
  ['/payment-policy', '0.3', 'yearly'],
];

const SERVICES = [
  ['housing', '/housing/'],
  ['transport', '/transport/'],
  ['offers', '/offers/'],
  ['study-spots', '/study-spots/'],
];

const esc = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function listings(service) {
  const urls = [];
  for (let page = 1; page <= 40; page += 1) {
    const response = await fetch(`${API}/api/v1/public/catalog/${service}?page=${page}`, {
      headers: { accept: 'application/json' },
    });
    if (!response.ok) break;
    const body = await response.json();
    const items = body?.data?.items ?? [];
    /* Demo rows are the desk's own test listings: a crawler that indexes them
       advertises a sample as if it were a shop's real offer (owner, 23 Dec 2026). */
    for (const item of items) if (item?.id && !String(item.id).startsWith('demo-')) urls.push(item.id);
    if (!body?.data?.hasMore) break;
  }
  return urls;
}

const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
for (const [path, priority, change] of STATIC) {
  lines.push(`  <url><loc>${SITE}${path}</loc><changefreq>${change}</changefreq><priority>${priority}</priority></url>`);
}
for (const [service, prefix] of SERVICES) {
  let ids = [];
  try {
    ids = await listings(service);
  } catch {
    ids = [];
  }
  for (const id of ids) {
    lines.push(`  <url><loc>${esc(SITE + prefix + id)}</loc><changefreq>weekly</changefreq><priority>0.7</priority></url>`);
  }
  console.log(`${service}: ${ids.length} listings`);
}
lines.push('</urlset>', '');
writeFileSync(new URL('../public/sitemap.xml', import.meta.url), lines.join('\n'), 'utf8');
console.log('sitemap written:', lines.length - 3, 'urls');
