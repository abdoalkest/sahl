import type { Money } from './api-types.js';

/**
 * Money helpers. Amounts are decimal strings end to end; nothing here ever
 * turns an amount into a JavaScript float.
 */
const MONEY_PATTERN = /^-?\d{1,12}(\.\d{1,2})?$/;

export function isMoney(value: string): value is Money {
  return MONEY_PATTERN.test(value);
}

/** Formats "1250.00" for display. Digits stay Latin in both locales by design. */
export function formatMoney(value: Money, locale: 'ar' | 'en', currency = 'EGP'): string {
  const [whole, fraction] = value.split('.');
  const grouped = (whole ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const amount = fraction ? `${grouped}.${fraction}` : grouped;
  return locale === 'ar' ? `${amount} ج.م` : `EGP ${amount}`;
}
