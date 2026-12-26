/**
 * One place for numbers, money and dates, so the same value reads the same way
 * on every screen. Western digits throughout, and money is always wrapped in an
 * isolate so the amount and the currency can never be reordered by the bidi
 * algorithm, whatever sits around them.
 */
const LOCALE = { ar: 'ar-EG-u-nu-latn', en: 'en-GB' } as const;

/** U+2068 FIRST STRONG ISOLATE … U+2069 POP DIRECTIONAL ISOLATE. */
export function isolate(text: string): string {
  return `\u2068${text}\u2069`;
}

export function formatNumber(value: number, locale: 'ar' | 'en'): string {
  return new Intl.NumberFormat(LOCALE[locale], { maximumFractionDigits: 2 }).format(value);
}

/** Money in the currency the product quotes: EGP, written once, never abbreviated. */
export function formatMoney(value: string | number | null, locale: 'ar' | 'en'): string {
  if (value === null) return '—';
  const amount = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(amount)) return '—';
  const formatted = new Intl.NumberFormat(LOCALE[locale], {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
  return isolate(locale === 'ar' ? `${formatted} جنيه` : `EGP ${formatted}`);
}

/** The same money, split so a big numeral can sit next to its unit without wrapping. */
export function moneyParts(value: string | number | null, locale: 'ar' | 'en'): { amount: string; unit: string } {
  if (value === null) return { amount: '—', unit: '' };
  const amount = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(amount)) return { amount: '—', unit: '' };
  return {
    amount: new Intl.NumberFormat(LOCALE[locale], { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(amount),
    unit: locale === 'ar' ? 'جنيه' : 'EGP',
  };
}

export function formatDateTime(iso: string, locale: 'ar' | 'en'): string {
  return isolate(
    new Intl.DateTimeFormat(LOCALE[locale], {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso)),
  );
}

export function formatLongDay(iso: string | Date, locale: 'ar' | 'en'): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  return isolate(
    new Intl.DateTimeFormat(LOCALE[locale], { weekday: 'long', day: 'numeric', month: 'long' }).format(date),
  );
}

export function formatDay(iso: string, locale: 'ar' | 'en'): string {
  return isolate(
    new Intl.DateTimeFormat(LOCALE[locale], { day: 'numeric', month: 'short' }).format(new Date(iso)),
  );
}

/**
 * A mobile written the way a person writes it: 0109 001 1224. The database
 * keeps one canonical form (201090011224) and every screen used to print that
 * raw, which reads like a serial number and overflows a narrow card
 * (owner, 25 Dec 2026).
 */
export function formatPhone(value: string | null | undefined): string {
  if (!value) return '';
  const digits = value.replace(/[^\d]/g, '');
  const local = digits.startsWith('20') && digits.length === 12 ? `0${digits.slice(2)}` : digits;
  if (local.length === 11) return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
  if (local.length === 10) return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
  return local;
}
