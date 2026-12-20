import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

/**
 * The pages a visitor reads without signing in: about, terms, privacy, the
 * refund rules. They live in the database so an admin can change them, and the
 * web app keeps a written default for any page nobody has touched, so a page is
 * never blank.
 */
export const PAGES = ['about', 'terms', 'privacy', 'refunds', 'transport-policy', 'payment-policy'] as const;
export type PageKey = (typeof PAGES)[number];

const pageKey = z.enum(PAGES);

const pageInput = z
  .object({
    titleAr: z.string().trim().min(2).max(120),
    titleEn: z.string().trim().min(2).max(120),
    bodyAr: z.string().trim().min(20).max(8000),
    bodyEn: z.string().trim().min(20).max(8000),
  })
  .strict();

const TABLE = 'platform_pages';

const ENSURE_SQL = `
  CREATE TABLE IF NOT EXISTS ${TABLE} (
    key        text        PRIMARY KEY,
    title_ar   text        NOT NULL,
    title_en   text        NOT NULL,
    body_ar    text        NOT NULL,
    body_en    text        NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by text
  )
`;

type Prisma = NonNullable<ReturnType<typeof getPrisma>>;
let ensured = false;

async function ensure(prisma: Prisma): Promise<void> {
  if (ensured) return;
  await prisma.$executeRawUnsafe(ENSURE_SQL);
  ensured = true;
}

type Row = {
  key: string;
  title_ar: string;
  title_en: string;
  body_ar: string;
  body_en: string;
  updated_at: Date;
};

const shape = (row: Row) => ({
  key: row.key,
  titleAr: row.title_ar,
  titleEn: row.title_en,
  bodyAr: row.body_ar,
  bodyEn: row.body_en,
  updatedAt: row.updated_at.toISOString(),
});

export const publicPagesRouter = Router();

publicPagesRouter.get(
  '/pages/:key',
  asyncHandler(async (req, res) => {
    const key = pageKey.safeParse(String(req.params.key));
    if (!key.success) throw HttpError.notFound('That page does not exist.');
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    await ensure(prisma);
    const rows = await prisma.$queryRawUnsafe<Row[]>(`SELECT * FROM ${TABLE} WHERE key = $1`, key.data);
    const row = rows[0];
    res.setHeader('cache-control', 'no-store');
    /* No row means the written default is what the reader sees. */
    sendData(res, { page: row ? shape(row) : null });
  }),
);

export const adminPagesRouter = Router();
adminPagesRouter.use(requireAuth, requireRole('ADMIN'));

adminPagesRouter.get(
  '/pages',
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    await ensure(prisma);
    const rows = await prisma.$queryRawUnsafe<Row[]>(`SELECT * FROM ${TABLE} ORDER BY key`);
    sendData(res, { pages: rows.map(shape) });
  }),
);

adminPagesRouter.put(
  '/pages/:key',
  asyncHandler(async (req, res) => {
    const key = pageKey.safeParse(String(req.params.key));
    if (!key.success) throw HttpError.notFound('That page does not exist.');
    const parsed = pageInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    await ensure(prisma);
    const rows = await prisma.$queryRawUnsafe<Row[]>(
      `INSERT INTO ${TABLE} (key, title_ar, title_en, body_ar, body_en, updated_at, updated_by)
       VALUES ($1, $2, $3, $4, $5, now(), $6)
       ON CONFLICT (key) DO UPDATE
         SET title_ar = EXCLUDED.title_ar, title_en = EXCLUDED.title_en,
             body_ar = EXCLUDED.body_ar, body_en = EXCLUDED.body_en,
             updated_at = now(), updated_by = EXCLUDED.updated_by
       RETURNING *`,
      key.data,
      parsed.data.titleAr,
      parsed.data.titleEn,
      parsed.data.bodyAr,
      parsed.data.bodyEn,
      req.auth!.userId,
    );
    await prisma.auditLog
      .create({
        data: {
          actorId: req.auth!.userId,
          action: 'PLATFORM_PAGE_UPDATED',
          entityType: 'PLATFORM_PAGE',
          entityId: key.data,
          after: { key: key.data, titleAr: parsed.data.titleAr, titleEn: parsed.data.titleEn },
        },
      })
      .catch(() => undefined);
    sendData(res, { page: shape(rows[0] as Row) });
  }),
);
