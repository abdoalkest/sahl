/**
 * Every responsive image in the web app is built by `imageProps()`, which turns
 * `/img/home/flat-640.webp` into a srcSet of `flat-640.webp 640w, flat-960.webp 960w`.
 * If a variant in that srcSet is missing the browser picks it anyway (srcSet picks
 * by width, not by what exists) and the card shows a broken image. That is what
 * happened on the live site: no `-960` file existed anywhere, so every catalogue
 * card on a desktop viewport was broken.
 *
 * This test walks the image folders and fails if a base has some sizes but not
 * the ones imageProps asks for.
 */
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const REQUIRED = [640, 960];
const folders = ['public/img/home'];
let checked = 0;
const failures = [];

for (const folder of folders) {
  const dir = join(root, folder);
  let files;
  try {
    files = readdirSync(dir);
  } catch {
    continue;
  }
  const byBase = new Map();
  for (const file of files) {
    const m = /^(.*)-(\d+)\.webp$/.exec(file);
    if (!m) continue;
    const base = m[1];
    if (!byBase.has(base)) byBase.set(base, new Set());
    byBase.get(base).add(Number(m[2]));
  }
  for (const [base, sizes] of byBase) {
    checked += 1;
    for (const need of REQUIRED) {
      if (!sizes.has(need)) failures.push(`${folder}/${base}: missing -${need}.webp (has ${[...sizes].sort((a, b) => a - b).join(', ')})`);
    }
  }
}

if (failures.length) {
  console.error(`image variants: ${failures.length} problem(s)`);
  for (const f of failures) console.error('  ' + f);
  process.exit(1);
}
console.log(`image variants: ok (${checked} image sets, sizes ${REQUIRED.join('/')} present)`);
