/**
 * Arabic counts its nouns in four bands and English in two, so a number next to
 * a noun cannot be one string with the noun baked in. Every count on the site
 * goes through here.
 */
export type CountForms = {
  ar: { one: string; two: string; few: string; many: string };
  en: { one: string; many: string };
};

export function countLabel(count: number, forms: CountForms, locale: 'ar' | 'en'): string {
  if (locale === 'en') return count === 1 ? forms.en.one : forms.en.many;
  const n = Math.abs(count);
  if (n === 1) return forms.ar.one;
  if (n === 2) return forms.ar.two;
  if (n >= 3 && n <= 10) return forms.ar.few;
  return forms.ar.many;
}

/** The cafe's count, used on the public cafes page. */
export const CAFE_FORMS: CountForms = {
  ar: { one: 'كافيه مشارك', two: 'كافيه مشارك', few: 'كافيهات مشاركة', many: 'كافيه مشارك' },
  en: { one: 'cafe taking part', many: 'cafes taking part' },
};
