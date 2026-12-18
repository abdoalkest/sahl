import { z } from 'zod';

/**
 * Emails and phones are normalised before they are stored or compared, so the
 * same person cannot end up with two accounts by typing a space or a local
 * Egyptian prefix. The stored phone is always +20 followed by ten digits.
 */
export function normaliseEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function normalisePhone(value: string): string | null {
  const digits = value.replace(/[^\d]/g, '');
  const withoutCountry = digits.startsWith('0020')
    ? digits.slice(4)
    : digits.startsWith('20')
      ? digits.slice(2)
      : digits;
  // Local Egyptian mobiles are written 01xxxxxxxxx; the stored form is +201xxxxxxxxx.
  const national = withoutCountry.length === 11 && withoutCountry.startsWith('0')
    ? withoutCountry.slice(1)
    : withoutCountry;
  if (/^1[0125]\d{8}$/.test(national)) return `+20${national}`;
  return null;
}

export const emailSchema = z.string().trim().max(254).pipe(z.email()).transform(normaliseEmail);

export const phoneSchema = z
  .string()
  .trim()
  .max(30)
  .transform((value, ctx) => {
    const normalised = normalisePhone(value);
    if (!normalised) {
      ctx.addIssue({
        code: 'custom',
        message: 'Enter an Egyptian mobile number, for example 01012345678.',
      });
      return z.NEVER;
    }
    return normalised;
  });

export const passwordSchema = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .max(200, 'Use at most 200 characters.')
  .refine((value) => /[A-Za-z\u0600-\u06FF]/.test(value), 'Include at least one letter.')
  .refine((value) => /\d/.test(value), 'Include at least one number.');

export const fullNameSchema = z.string().trim().min(2).max(100);

/**
 * A business contact number may be a landline: Tanta numbers are 040 + seven
 * digits. Mobiles are still normalised to +20; a landline is kept local because
 * that is how a customer dials it.
 */
export const contactPhoneSchema = z
  .string()
  .trim()
  .max(30)
  .transform((value, ctx) => {
    const mobile = normalisePhone(value);
    if (mobile) return mobile;
    const digits = value.replace(/[^\d]/g, '');
    if (/^0\d{8,9}$/.test(digits)) return digits;
    ctx.addIssue({
      code: 'custom',
      message: 'Enter a mobile (01012345678) or a landline with its area code (0403334444).',
    });
    return z.NEVER;
  });
