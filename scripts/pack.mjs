/**
 * Build the package that leaves this machine.
 *
 * A package is a handover, and it must never carry a secret: `apps/api/.env`
 * holds the database URL, the code pepper and the MFA key, and it is untracked
 * (correctly) but sits on disk, so a plain `tar .` picked it up (security
 * review, 25 Dec 2026). This packs the tree, refuses to include any `.env`
 * other than `.env.example`, and checks the finished archive before saying
 * where it is.
 *
 *   node scripts/pack.mjs z v
 */
import { execFileSync } from 'node:child_process';
import { statSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const name = process.argv.slice(2).join('') || 'sahl-package';
const archive = `/tmp/sahl-package-${name}.tar.gz`;

execFileSync('tar', [
  '--exclude=node_modules',
  '--exclude=.git',
  '--exclude=dist',
  '--exclude=screenshots',
  '--exclude=.turbo',
  /* No secret leaves in a package, whatever the working copy looks like.
     The patterns name the file itself, so `.env.example` — which exists to be
     read — stays in. */
  '--exclude=./.env',
  '--exclude=*/.env',
  '--exclude=./.env.local',
  '--exclude=*/.env.local',
  '--exclude=*/.env.development',
  '--exclude=*/.env.production',
  '--exclude=*/.env.test',
  '--exclude=*.pem',
  '--exclude=*.key',
  '-czf',
  archive,
  '.',
], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });

const listing = execFileSync('tar', ['-tzf', archive], { cwd: root, encoding: 'utf8' }).split('\n');
const leaked = listing.filter((entry) => {
  const base = path.basename(entry);
  if (base === '.env.example') return false;
  return base === '.env' || base.startsWith('.env.') || base.endsWith('.pem') || base.endsWith('.key');
});

if (leaked.length) {
  console.error('Refusing to ship: the archive contains secrets:\n' + leaked.map((l) => `  ${l}`).join('\n'));
  process.exit(1);
}

const target = `/downloads/sahl-package-${name}.tar.gz`;
copyFileSync(archive, target);
const size = statSync(target).size;
console.log(`${target} — ${(size / 1024 / 1024).toFixed(1)} MB, ${listing.length} entries, no secrets`);
