import sharp from 'sharp';
import type { Metadata } from 'sharp';

/**
 * Every uploaded picture is decoded and written again before it is stored.
 *
 * Checking the first bytes only proves the file starts like an image. It says
 * nothing about what follows them: a valid PNG header with a payload behind it,
 * a JPEG carrying a camera's location, or a decompression bomb that is a few
 * kilobytes on disk and gigabytes in memory. Decoding and re-encoding drops all
 * of that: what is stored is pixels this process wrote itself, with no metadata
 * and at a size it chose.
 */
export const MAX_DIMENSION = 4000;
/** Forty megapixels: a phone photo is around twelve, and a bomb is not. */
export const MAX_PIXELS = 40_000_000;

export type Reencoded = {
  bytes: Buffer;
  mimeType: 'image/webp';
  width: number;
  height: number;
};

export class ImageRejected extends Error {
  constructor(readonly reason: 'unreadable' | 'too_large') {
    super(reason);
  }
}

export async function reencodeImage(input: Buffer): Promise<Reencoded> {
  let meta: Metadata;
  try {
    meta = await sharp(input, { failOn: 'error', limitInputPixels: MAX_PIXELS }).metadata();
  } catch {
    throw new ImageRejected('unreadable');
  }
  if (!meta.width || !meta.height) throw new ImageRejected('unreadable');
  if (meta.width * meta.height > MAX_PIXELS) throw new ImageRejected('too_large');

  try {
    const pipeline = sharp(input, { failOn: 'error', limitInputPixels: MAX_PIXELS });
    /* `withoutEnlargement` keeps a small picture small; a picture over the
       ceiling is scaled down rather than refused, because a 12-megapixel phone
       photo is normal and a 6000-pixel side is not worth an error. */
    const bytes = await pipeline
      .rotate()
      .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    const out = await sharp(bytes).metadata();
    return { bytes, mimeType: 'image/webp', width: out.width ?? meta.width, height: out.height ?? meta.height };
  } catch {
    throw new ImageRejected('unreadable');
  }
}

/** True when the declared type is a picture this module rewrites. */
export const isImageType = (declared: string): boolean =>
  ['image/png', 'image/jpeg', 'image/webp'].includes(declared.toLowerCase());
