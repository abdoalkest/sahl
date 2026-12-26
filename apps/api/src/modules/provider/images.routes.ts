import { createHash } from 'node:crypto';
import { Router } from 'express';
import express from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { env } from '../../env.js';
import { withAccountLock } from '../../lib/upload-lock.js';
import { ImageRejected, reencodeImage } from '../../lib/images.js';

/**
 * Real image uploads (open work item 4). A file arrives as the raw body, the
 * media type is the declared one, and the leading bytes have to be that type.
 * The bytes are kept in the row so they survive a deploy, and the only way to
 * read one back is the public route that serves exactly those bytes.
 */
export const providerImagesRouter = Router();
providerImagesRouter.use(requireAuth, requireRole('PROPERTY_OWNER', 'RESTAURANT_OWNER', 'ADMIN'));

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export function assertImage(mimeType: string | undefined, size: number): asserts mimeType is string {
  if (!mimeType || !ALLOWED_IMAGE_TYPES.includes(mimeType as (typeof ALLOWED_IMAGE_TYPES)[number])) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Images must be a JPEG, PNG or WebP file.', {
      field: 'image',
      allowed: ALLOWED_IMAGE_TYPES,
    });
  }
  if (size === 0) throw new HttpError(422, 'VALIDATION_ERROR', 'The uploaded image is empty.', { field: 'image' });
  if (size > MAX_IMAGE_BYTES) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Images are limited to 3 MB.', {
      field: 'image',
      maxBytes: MAX_IMAGE_BYTES,
    });
  }
}

/** A renamed file is refused: the first bytes have to be the declared type. */
export function looksLikeImage(bytes: Buffer, mimeType: string): boolean {
  if (mimeType === 'image/png') return bytes.subarray(1, 4).toString('latin1') === 'PNG';
  if (mimeType === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8;
  if (mimeType === 'image/webp') {
    return bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP';
  }
  return false;
}

const kindSchema = z.enum(['PROPERTY', 'RESTAURANT', 'OFFER', 'AVATAR']);

/** Forty photos and thirty megabytes per account per day. */
const IMAGES_PER_DAY = 40;
const IMAGE_BYTES_PER_DAY = 30 * 1024 * 1024;

/**
 * The public address of an uploaded image.
 *
 * It comes from `PUBLIC_BASE_URL` when that is set, and only falls back to the
 * request's own host. A stored URL built from `Host` is whatever the caller sent:
 * a proxy, a preview host or a forged header ends up written into the row, and
 * the image then points at a host that has nothing to do with this product
 * (review, 21 Dec 2026).
 */
export function imageUrlFor(req: { protocol: string; get(name: string): string | undefined }, id: string): string {
  /* Production refuses to boot without this (see env.ts), so the Host fallback
     only exists for a developer's own machine. */
  const origin = env.publicBaseUrl ?? `${req.protocol}://${req.get('host')}`;
  return `${origin}/api/v1/public/images/${id}`;
}

const ASSET_PATH = /\/api\/v1\/public\/images\/([a-z0-9]+)\/?$/i;

/**
 * An image address that points at this product has to point at the caller's
 * own upload. Somebody else's asset id would put another shop's photo on this
 * listing. Addresses elsewhere (a shop's own CDN) are left alone.
 */
export async function assertOwnImageUrls(
  prisma: NonNullable<ReturnType<typeof getPrisma>>,
  userId: string,
  urls: Array<string | null | undefined>,
): Promise<void> {
  const ids = urls
    .map((url) => (typeof url === 'string' ? ASSET_PATH.exec(url.trim())?.[1] : undefined))
    .filter((id): id is string => Boolean(id));
  if (ids.length === 0) return;
  const owned = await prisma.imageAsset.count({ where: { id: { in: ids }, ownerId: userId } });
  if (owned !== new Set(ids).size) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'That image was not uploaded from this account.', {
      field: 'image',
    });
  }
}

providerImagesRouter.post(
  '/images',
  express.raw({ type: [...ALLOWED_IMAGE_TYPES], limit: '3mb' }),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const kind = kindSchema.safeParse(req.query.kind ?? 'PROPERTY');
    if (!kind.success) throw HttpError.validation(kind.error.issues);
    const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const declared = req.get('content-type')?.split(';')[0]?.trim();
    assertImage(declared, bytes.length);
    if (!looksLikeImage(bytes, declared)) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'The file is not the type it claims to be.', {
        field: 'image',
        declared,
      });
    }
    /* A ceiling per account per day, counted under the account's row lock: the
       verification documents had one and these did not, so one account could
       fill the table with three-megabyte photos (review, 22 Dec 2026). */
    /* Decoded and written again before anything is counted or stored: what goes
       in is pixels this process produced, with no metadata behind them. */
    let stored = bytes;
    let storedType = declared;
    try {
      const clean = await reencodeImage(bytes);
      stored = clean.bytes;
      storedType = clean.mimeType;
    } catch (error) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That picture could not be read.', {
        field: 'image',
        reason: error instanceof ImageRejected ? error.reason : 'unreadable',
      });
    }
    const asset = await withAccountLock<{ id: string; mimeType: string; sizeBytes: number }>(prisma, req.auth!.userId, async (tx) => {
      const typed = tx as unknown as typeof prisma;
      const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const used = await typed.imageAsset.aggregate({
        where: { ownerId: req.auth!.userId, createdAt: { gte: dayAgo } },
        _count: { _all: true },
        _sum: { sizeBytes: true },
      });
      if (used._count._all >= IMAGES_PER_DAY) {
        throw new HttpError(429, 'RATE_LIMITED', 'That is too many photos in one day.', {
          field: 'image',
          limit: IMAGES_PER_DAY,
          used: used._count._all,
        });
      }
      if ((used._sum.sizeBytes ?? 0) + stored.length > IMAGE_BYTES_PER_DAY) {
        throw new HttpError(429, 'RATE_LIMITED', 'That is too much uploaded in one day.', {
          field: 'image',
          limitBytes: IMAGE_BYTES_PER_DAY,
          usedBytes: used._sum.sizeBytes ?? 0,
        });
      }
      /* One picture, one account. The same bytes already sitting under another
         account's listing is that listing's photograph, and a second shop
         selling with it is selling with someone else's shop (owner, 25 Dec
         2026). Re-uploading your own picture is not blocked. */
      const contentHash = createHash('sha256').update(stored).digest('hex');
      const reused = await typed.imageAsset.findFirst({
        where: { contentHash, ownerId: { not: req.auth!.userId } },
        select: { id: true },
      });
      if (reused) {
        throw new HttpError(409, 'CONFLICT', 'This picture is already used on another account’s listing.', {
          field: 'image',
          reason: 'REUSED_PICTURE',
        });
      }
      return typed.imageAsset.create({
        data: {
          ownerId: req.auth!.userId,
          kind: kind.data,
          mimeType: storedType,
          sizeBytes: stored.length,
          data: new Uint8Array(stored),
          contentHash,
        },
        select: { id: true, mimeType: true, sizeBytes: true },
      });
    });
    sendData(res, { image: { ...asset, url: imageUrlFor(req, asset.id) } }, 201);
  }),
);
