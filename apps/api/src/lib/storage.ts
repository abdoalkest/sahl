import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from './http.js';

/**
 * Documents live on disk under a private root, never under a public path and
 * never with a name the uploader chose. The database keeps the key; the only
 * way to read a file back is the authenticated route that checks who is asking.
 */
const ROOT = path.resolve(process.env.DOCUMENT_ROOT ?? path.join(process.cwd(), 'var', 'verification-documents'));

export const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;

export const ALLOWED_DOCUMENT_TYPES = [
  'image/jpeg',
  'image/png',
  'application/pdf',
] as const;

const EXTENSION: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'application/pdf': '.pdf',
};

export function assertAllowedDocument(mimeType: string | undefined, size: number): asserts mimeType is string {
  if (!mimeType || !ALLOWED_DOCUMENT_TYPES.includes(mimeType as (typeof ALLOWED_DOCUMENT_TYPES)[number])) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Documents must be a JPEG, PNG or PDF file.', {
      field: 'document',
      allowed: ALLOWED_DOCUMENT_TYPES,
    });
  }
  if (size === 0) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'The uploaded file is empty.', { field: 'document' });
  }
  if (size > MAX_DOCUMENT_BYTES) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Documents are limited to 4 MB.', {
      field: 'document',
      maxBytes: MAX_DOCUMENT_BYTES,
    });
  }
}

/** Checks the leading bytes match the declared type, so a renamed file is refused. */
export function looksLikeDeclaredType(bytes: Buffer, mimeType: string): boolean {
  if (mimeType === 'application/pdf') return bytes.subarray(0, 5).toString('latin1') === '%PDF-';
  if (mimeType === 'image/png') return bytes.subarray(1, 4).toString('latin1') === 'PNG';
  if (mimeType === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8;
  return false;
}

/**
 * The key is all that is made here. The bytes go into the document's own row:
 * a serverless function has no writable disk that survives the next request, so
 * a file on disk would vanish before the admin opened it.
 */
export function newFileKey(mimeType: string): string {
  return `${randomUUID()}${EXTENSION[mimeType] ?? ''}`;
}

export async function readDocument(fileKey: string): Promise<Buffer> {
  const target = path.join(ROOT, path.basename(fileKey));
  try {
    await stat(target);
  } catch {
    /* "No longer stored" reads as history. The truth is that the bytes are not
     there, so an admin knows the paper still has to be asked for. */
    throw new HttpError(404, 'NOT_FOUND', 'The file for that document is not on the server.');
  }
  return readFile(target);
}

export function streamDocument(fileKey: string) {
  return createReadStream(path.join(ROOT, path.basename(fileKey)));
}

export async function deleteDocument(fileKey: string): Promise<void> {
  try {
    await rm(path.join(ROOT, path.basename(fileKey)), { force: true });
  } catch {
    // Nothing on disk is the normal case once documents live in their rows.
  }
}
