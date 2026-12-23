/**
 * What a validation refusal is actually about.
 *
 * The API answers a bad field with a 422 that names the field and says what is
 * wrong with it. That used to reach the page as one grey sentence at the top, so
 * somebody with a mistyped mobile had no way to know which box to fix. This turns
 * the refusal into one message per field, in the language the page is in.
 */

type Issue = { path?: unknown; message?: unknown };

const ARABIC: Record<string, string> = {
  'Enter an Egyptian mobile number, for example 01012345678.': 'اكتب رقم موبايل مصري، مثال 01012345678.',
  'Enter a mobile (01012345678) or a landline with its area code (0403334444).': 'اكتب موبايل (01012345678) أو أرضي بكود المحافظة (0403334444).',
  'Use at least 8 characters.': 'كلمة السر ٨ حروف على الأقل.',
  'Use at most 200 characters.': 'الحد الأقصى ٢٠٠ حرف.',
  'Invalid email address': 'اكتب بريد إلكتروني صحيح.',
  'Invalid email': 'اكتب بريد إلكتروني صحيح.',
};

const GENERIC = 'القيمة دي مش مظبوطة، راجعها.';

const isArabic = (): boolean =>
  typeof document === 'undefined' || document.documentElement.lang !== 'en';

const messageFor = (raw: string): string => {
  if (!isArabic()) return raw;
  if (ARABIC[raw]) return ARABIC[raw];
  /* Zod's own wording is developer text; it is never shown as-is. */
  if (/^Too small|^Too big|^Invalid|^Expected|^Required/i.test(raw)) return GENERIC;
  return raw;
};

/** Anything the API client threw, read by shape so this file stays testable alone. */
type Refusal = { status?: number; details?: unknown; message?: string };

const asRefusal = (error: unknown): Refusal | null =>
  error !== null && typeof error === 'object' && 'status' in error ? (error as Refusal) : null;

/** One message per top-level field name. Empty when the error is not about fields. */
export function fieldErrors(error: unknown): Record<string, string> {
  const refusal = asRefusal(error);
  if (!refusal || refusal.status !== 422) return {};
  const details = refusal.details;
  if (!Array.isArray(details)) return {};
  const out: Record<string, string> = {};
  for (const issue of details as Issue[]) {
    const path = Array.isArray(issue.path) ? issue.path : [];
    const field = path.length ? String(path[0]) : '';
    if (!field || out[field]) continue;
    out[field] = messageFor(String(issue.message ?? GENERIC));
  }
  return out;
}

/** The first message of a refusal that names no field, for the line at the top. */
export function formMessage(error: unknown, fallback: string): string {
  const refusal = asRefusal(error);
  if (!refusal) return fallback;
  if (Object.keys(fieldErrors(error)).length > 0) return '';
  return refusal.message ?? fallback;
}
