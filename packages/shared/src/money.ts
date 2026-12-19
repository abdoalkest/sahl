import type { Money } from './api-types.js';

/**
 * Money helpers. Amounts are decimal strings end to end; nothing here ever
 * turns an amount into a JavaScript float.
 */
const MONEY_PATTERN = /^-?\d{1,12}(\.\d{1,2})?$/;

export function isMoney(value: string): value is Money {
  return MONEY_PATTERN.test(value);
}

/**
 * Formats "1250.00" for display. Digits stay Latin in both locales by design,
 * and a whole amount never shows a fraction: the site writes "1,250 جنيه", not
 * "1,250.00 ج.م", so a price reads the same on a card and in a receipt.
 */
export function formatMoney(value: Money, locale: 'ar' | 'en', _currency = 'EGP'): string {
  const [whole, fraction] = value.split('.');
  const grouped = (whole ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const cents = (fraction ?? '').replace(/0+$/, '');
  const amount = cents ? `${grouped}.${cents}` : grouped;
  const text = locale === 'ar' ? `${amount} جنيه` : `EGP ${amount}`;
  return `\u2068${text}\u2069`;
}
