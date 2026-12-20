/**
 * The account the tests act as. It is never written into the repository: the
 * address lives in the gitignored apps/api/.env as ADMIN_EMAIL, or in the
 * environment. CI seeds its own admin, so it needs nothing else.
 */
import { readFileSync } from 'node:fs';

const env = (() => {
  try {
    return readFileSync(new URL('../.env', import.meta.url), 'utf8');
  } catch {
    return '';
  }
})();

export const ADMIN_EMAIL =
  process.env.ADMIN_EMAIL ?? /^ADMIN_EMAIL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '') ?? 'admin@example.invalid';
