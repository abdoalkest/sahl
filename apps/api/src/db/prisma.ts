import { PrismaClient } from '@prisma/client';
import { env, isDatabaseConfigured } from '../env.js';

/**
 * A single Prisma client for the process, created lazily and only when a
 * connection string exists. `getPrisma()` returning null is the honest signal
 * that this deployment has no database yet; callers answer 503 with
 * DATABASE_NOT_CONFIGURED rather than inventing data.
 */
let client: PrismaClient | null = null;

export function getPrisma(): PrismaClient | null {
  if (!isDatabaseConfigured) return null;
  if (!client) {
    client = new PrismaClient({
      datasources: { db: { url: env.databaseUrl as string } },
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
