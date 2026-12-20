import 'dotenv/config';
import { z } from 'zod';

/**
 * Environment parsing happens once, at boot, and fails loudly on a malformed
 * value. DATABASE_URL is optional on purpose: the API must be able to start and
 * answer honestly ("database not configured") instead of pretending it has a
 * database or falling back to a placeholder connection string.
 */
const envSchema = z.object({
  /* Production unless something says otherwise: an unset NODE_ENV on a host
     must not quietly switch the development conveniences on. */
  NODE_ENV: z.enum(['development', 'test', 'production']).default('production'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().trim().optional(),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  EMAIL_API_KEY: z.string().trim().optional(),
  EMAIL_FROM: z.string().trim().optional(),
  /* The secret that turns a six-digit code into an HMAC. It never goes in the
     database, and rotating it means setting the new one here and the old one in
     CODE_PEPPER_PREVIOUS until every outstanding code has expired. */
  CODE_PEPPER: z.string().trim().min(16).optional(),
  CODE_PEPPER_PREVIOUS: z.string().trim().min(16).optional(),
  /* Codes go back in the API response only when this is set on purpose. */
  ALLOW_CODE_ECHO: z.enum(['true', 'false']).optional(),
  /* Requests a minute from one address. Raised only for a test run, where one
     machine is every user at once. */
  GENERAL_RATE_LIMIT: z.coerce.number().int().min(1).optional(),
});

const parsed = envSchema.safeParse(Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== '')));

if (!parsed.success) {
  const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
  throw new Error(`Invalid environment:\n${issues.join('\n')}`);
}

/* In production the pepper is not optional. Without it a six-digit code is
   protected by nothing but its own shortness: anyone holding a copy of the
   database can hash a million candidates and read every live code. A deployment
   that cannot keep that promise should not start — a silent fall back to a bare
   hash is the one failure nobody would notice. */
if (parsed.data.NODE_ENV === 'production' && !parsed.data.CODE_PEPPER) {
  throw new Error(
    'CODE_PEPPER is required in production: verification codes are stored as an HMAC keyed by it. ' +
      'Set it in the environment (16 characters or more) and start again.',
  );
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
  codePepper: parsed.data.CODE_PEPPER ?? null,
  codePepperPrevious: parsed.data.CODE_PEPPER_PREVIOUS ?? null,
  emailApiKey: parsed.data.EMAIL_API_KEY ?? null,
  emailFrom: parsed.data.EMAIL_FROM ?? null,
  allowCodeEcho: parsed.data.ALLOW_CODE_ECHO === 'true',
  generalRateLimit: parsed.data.GENERAL_RATE_LIMIT ?? 120,
  version: '0.1.0',
} as const;

export const isDatabaseConfigured = env.databaseUrl !== null;
