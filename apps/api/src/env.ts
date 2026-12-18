import 'dotenv/config';
import { z } from 'zod';

/**
 * Environment parsing happens once, at boot, and fails loudly on a malformed
 * value. DATABASE_URL is optional on purpose: the API must be able to start and
 * answer honestly ("database not configured") instead of pretending it has a
 * database or falling back to a placeholder connection string.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().trim().optional(),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  EMAIL_API_KEY: z.string().trim().optional(),
  EMAIL_FROM: z.string().trim().optional(),
});

const parsed = envSchema.safeParse(Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== '')));

if (!parsed.success) {
  const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
  throw new Error(`Invalid environment:\n${issues.join('\n')}`);
}

export const env = {
  nodeEnv: parsed.data.NODE_ENV,
  port: parsed.data.PORT,
  databaseUrl: parsed.data.DATABASE_URL && parsed.data.DATABASE_URL.length > 0
    ? parsed.data.DATABASE_URL
    : null,
  corsOrigins: parsed.data.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  emailApiKey: parsed.data.EMAIL_API_KEY ?? null,
  emailFrom: parsed.data.EMAIL_FROM ?? null,
  version: '0.1.0',
} as const;

export const isDatabaseConfigured = env.databaseUrl !== null;
