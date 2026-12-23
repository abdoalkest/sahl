import { PrismaClient } from '@prisma/client';
import { env, isDatabaseConfigured } from '../env.js';

/**
 * A single Prisma client for the process, created lazily and only when a
 * connection string exists. `getPrisma()` returning null is the honest signal
 * that this deployment has no database yet; callers answer 503 with
 * DATABASE_NOT_CONFIGURED rather than inventing data.
 */
let client: PrismaClient | null = null;

/**
 * A serverless function opens its own client, and Prisma's default pool of five
 * is what turned a busy minute into «Timed out fetching a new connection» — and
 * that timeout is what made the assistant answer from the catalogue instead of
 * from the model (deploy log, 22 Dec 2026). The pool is set on the URL, and only
 * when the URL does not already say what it wants.
 */
function pooledUrl(raw: string): string {
  try {
    const url = new URL(raw);
    /* Behind a pooler (Neon, PgBouncer) Prisma has to stop using prepared
       statements, and its own pool has to be one connection per function: the
       pooler is the pool (review, 22 Dec 2026). A direct connection keeps the
       larger pool, because there the client is the only pool. */
    const behindPooler = /-pooler\./.test(url.hostname);
    if (behindPooler) {
      if (!url.searchParams.has('pgbouncer')) url.searchParams.set('pgbouncer', 'true');
      if (!url.searchParams.has('connection_limit')) url.searchParams.set('connection_limit', '1');
    } else if (!url.searchParams.has('connection_limit')) {
      url.searchParams.set('connection_limit', '10');
    }
    if (!url.searchParams.has('pool_timeout')) url.searchParams.set('pool_timeout', '20');
    return url.toString();
  } catch {
    return raw;
  }
}

export function getPrisma(): PrismaClient | null {
  if (!isDatabaseConfigured) return null;
  if (!client) {
    client = new PrismaClient({
      datasources: { db: { url: pooledUrl(env.databaseUrl as string) } },
      log: [],
    });
  }
  return client;
}

export async function pingDatabase(): Promise<'connected' | 'unavailable' | 'not_configured'> {
  const prisma = getPrisma();
  if (!prisma) return 'not_configured';
  try {
    await prisma.$queryRaw`SELECT 1`;
    return 'connected';
  } catch {
    return 'unavailable';
  }
}

export async function disconnectPrisma(): Promise<void> {
  if (client) {
    await client.$disconnect();
    client = null;
  }
}
