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

/**
 * A name, not a sentence.
 *
 * A shop called «قهوة بون» has one name. The English page used to print a dash
 * for it, so two of thirty-two cards arrived with no title and a provider of
 * "—" (owner, 25 Dec 2026). Names are kept as their owner wrote them; prose
 * still follows `localized` above, which never switches language mid-sentence.
 */
export function localizedName(
  ar: string | null | undefined,
  en: string | null | undefined,
  locale: string,
): string {
  const english = en?.trim() ? en : null;
  const arabic = ar?.trim() ? ar : null;
  if (locale === 'en') return english ?? arabic ?? '';
  return arabic ?? english ?? '';
}
