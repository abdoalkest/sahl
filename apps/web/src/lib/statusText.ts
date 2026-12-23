/**
 * A status in the reader's language, with a floor.
 *
 * Every desk had its own map and every map fell back to the raw enum, so an
 * Arabic page could read "NO-SHOW" or "PENDING_APPROVAL" in the middle of a
 * sentence. The floor is a plain sentence instead (review, 23 Dec 2026).
 */
export function statusText(
  map: Record<string, readonly (string | undefined)[] | string> | undefined,
  status: string,
  locale: 'ar' | 'en',
): string {
  const entry = map?.[status];
  /* A single-language map is already in the reader's language. */
  if (typeof entry === 'string' && entry.trim()) return entry;
  if (Array.isArray(entry)) return String(entry[locale === 'ar' ? 0 : 1] ?? entry[0] ?? '');
  return locale === 'ar' ? 'حالة محدّثة' : 'Updated state';
}
