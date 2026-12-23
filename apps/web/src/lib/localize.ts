/**
 * Picking a value for the interface language. The English side never shows
 * Arabic text: if a record has no English value and its Arabic one is a proper
 * noun in Arabic letters, the row shows a neutral dash instead of switching
 * language under the reader. A value already written in Latin letters is kept.
 */
const ARABIC = /[\u0600-\u06FF]/;

export function localized(
  ar: string | null | undefined,
  en: string | null | undefined,
  locale: string,
): string {
  if (locale !== 'en') return ar ?? en ?? '';
  if (en && en.trim()) return en;
  if (ar && !ARABIC.test(ar)) return ar;
  return '—';
}
