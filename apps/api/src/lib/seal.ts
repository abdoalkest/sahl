import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

/**
 * A small envelope for a secret that has to be read back: the TOTP seed is
 * useless if it is stored as a hash, and unreadable if it is stored as text.
 * AES-256-GCM, a random IV per value, and the key derived from the environment
 * — never from the database, or a copy of the database is enough to read it.
 */
const VERSION = 'v1';

function key(): Buffer {
  const raw = process.env.MFA_ENCRYPTION_KEY;
  if (!raw || raw.length < 16) {
    throw new Error('MFA_ENCRYPTION_KEY is missing or too short: a second factor cannot be stored without it.');
  }
  /* scrypt turns whatever the operator set into a 32-byte key, so the value in
     the environment does not have to be a hex string nobody can type. */
  return scryptSync(raw, 'sahl-mfa-envelope', 32);
}

export function seal(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [VERSION, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), body.toString('base64url')].join('.');
}

export function open(sealed: string): string {
  const [version, iv, tag, body] = sealed.split('.');
  if (version !== VERSION || !iv || !tag || !body) throw new Error('That is not a sealed value.');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  /* GCM fails here, loudly, if a single byte was changed. */
  return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
}
