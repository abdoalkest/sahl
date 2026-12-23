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
  /* The address this API is reached on. Stored image addresses are built from
     it; a URL built from the request's own Host is whatever the caller sent, and
     a forged header would be written into the row for ever. */
  PUBLIC_BASE_URL: z.string().trim().url().optional(),
  /* Whether the desk account must carry a second factor before it can change
     a role, add an admin, suspend somebody or decide a verification. On in
     production; a local run or a test can turn it off while the screen is
     being built, and an account that has enrolled is checked either way. */
  MFA_REQUIRED: z.enum(['true', 'false']).optional(),
  /* The assistant's model. No key means the rules engine answers, which is what
     a build with no provider does; a key turns the model on. */
  AI_PROVIDER: z.enum(['gemini', 'groq', 'openrouter']).optional(),
  AI_API_KEY: z.string().trim().optional(),
  AI_MODEL: z.string().trim().optional(),
  /* 1 (the default) keeps the rules engine as the answer of last resort, so a
     quota that runs out never reaches the student as an error. */
  AI_FALLBACK: z.enum(['0', '1']).optional(),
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
/* In production the public address is not optional either: without it every
   stored image URL falls back to the request's Host, and one forged header
   writes a host that has nothing to do with this product into a permanent row.
   It also has to be https, or a browser will refuse the image on an https page. */
if (parsed.data.NODE_ENV === 'production') {
  const base = parsed.data.PUBLIC_BASE_URL;
  if (!base) {
    throw new Error(
      'PUBLIC_BASE_URL is required in production: uploaded images are addressed from it, and a link built from the request Host is not trustworthy.',
    );
  }
  if (!base.startsWith('https://')) {
    throw new Error(`PUBLIC_BASE_URL must be an https address in production, not ${base}.`);
  }
}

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
  /* In development both spellings of the dev server are allowed: a browser on
     127.0.0.1:5173 is a different origin from localhost:5173, and every write
     from the first one used to come back 403 "Requests must come from this
     site". Production keeps exactly what the environment names. */
  corsOrigins: Array.from(
    new Set([
      ...parsed.data.CORS_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean),
      ...((parsed.data.NODE_ENV ?? 'production') === 'production'
        ? []
        : ['http://localhost:5173', 'http://127.0.0.1:5173']),
    ]),
  ),
  publicBaseUrl: parsed.data.PUBLIC_BASE_URL?.replace(/\/$/, '') ?? null,
  /* Off unless the desk turns it on: a second factor nobody asked for is a
     queue at the door of a demo (owner, 22 Dec 2026). */
  mfaRequired: parsed.data.MFA_REQUIRED ? parsed.data.MFA_REQUIRED === 'true' : false,
  codePepper: parsed.data.CODE_PEPPER ?? null,
  codePepperPrevious: parsed.data.CODE_PEPPER_PREVIOUS ?? null,
  emailApiKey: parsed.data.EMAIL_API_KEY ?? null,
  emailFrom: parsed.data.EMAIL_FROM ?? null,
  /* Handing the verification code back in the response is the same as having no
     verification at all, so production can never switch it on, whatever the
     environment says. */
  allowCodeEcho: (parsed.data.NODE_ENV ?? 'production') !== 'production' && parsed.data.ALLOW_CODE_ECHO === 'true',
  generalRateLimit: parsed.data.GENERAL_RATE_LIMIT ?? 120,
  aiProvider: parsed.data.AI_PROVIDER ?? null,
  aiApiKey: parsed.data.AI_API_KEY ?? null,
  aiModel: parsed.data.AI_MODEL ?? null,
  aiFallback: (parsed.data.AI_FALLBACK ?? '1') === '1',
  version: '0.1.0',
} as const;

export const isDatabaseConfigured = env.databaseUrl !== null;
