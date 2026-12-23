/**
 * Arabic counts its nouns in four bands and English in two, so a number next to
 * a noun cannot be one string with the noun baked in. Every count on the site
 * goes through here.
 */
export type CountForms = {
  ar: { zero?: string; one: string; two: string; few: string; many: string };
  en: { zero?: string; one: string; many: string };
};

export function countLabel(count: number, forms: CountForms, locale: 'ar' | 'en'): string {
  /* Zero is a sentence, not a form of the noun: "مفيش" reads as an answer where
     "0 أصناف" reads as a table (review, 23 Dec 2026). */
  if (count === 0) return locale === 'ar' ? forms.ar.zero ?? 'مفيش' : forms.en.zero ?? 'none';
  if (locale === 'en') return count === 1 ? forms.en.one : forms.en.many;
  const n = Math.abs(count);
  if (n === 1) return forms.ar.one;
  if (n === 2) return forms.ar.two;
  if (n >= 3 && n <= 10) return forms.ar.few;
  return forms.ar.many;
}

/**
 * A number and its unit, drawn as one thing: when the number is zero the screen
 * says «مفيش» instead of printing a 0 with a noun after it, because a zero in a
 * figure box reads like a broken dashboard (owner, 23 Dec 2026).
 */
export function figureValue(count: number, locale: 'ar' | 'en'): string {
  if (count === 0) return locale === 'ar' ? 'مفيش' : 'None';
  return new Intl.NumberFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB').format(count);
}

/** The unit that follows a figure, empty when there is no figure to follow. */
export function figureUnit(count: number, unit: { ar: string; en: string }, locale: 'ar' | 'en'): string {
  return count === 0 ? '' : locale === 'ar' ? unit.ar : unit.en;
}

/** The cafe's count, used on the public cafes page. */
export const CAFE_FORMS: CountForms = {
  ar: { one: 'كافيه مشارك', two: 'كافيه مشارك', few: 'كافيهات مشاركة', many: 'كافيه مشارك' },
  en: { one: 'cafe taking part', many: 'cafes taking part' },
};
