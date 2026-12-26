/**
 * How an Arabic word is spelled on this platform.
 *
 * The same place is written with a hamza or without, with a ta-marbuta or a
 * ha, with or without the definite article: "الأسكندرية", "اسكندرية",
 * "الإسكندرية". A search that compares raw letters says "not found" about a
 * ride that is published (review, 23 Dec 2026). These helpers fold a word to
 * one spelling and hand back the spellings it could have been stored in.
 */
const ARABIC_FOLD: Array<[RegExp, string]> = [
  [/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, ''], // تشكيل
  [/[أإآٱ]/g, 'ا'],
  [/ى/g, 'ي'],
  [/ة/g, 'ه'],
  [/ـ/g, ''],
  [/[ؤئ]/g, 'ء'],
];

export function foldArabic(value: string): string {
  return ARABIC_FOLD.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), value);
}

/** The term plus the spellings it could have been written in. */
export function searchVariants(term: string): string[] {
  const folded = foldArabic(term);
  const out = new Set<string>([term, folded]);
  const back: Array<[string, string[]]> = [
    ['ا', ['ا', 'أ', 'إ', 'آ']],
    ['ي', ['ي', 'ى']],
    ['ه', ['ه', 'ة']],
    ['ء', ['ء', 'ؤ', 'ئ']],
  ];
  let expanded = folded;
  for (const [plain, forms] of back) {
    if (!expanded.includes(plain)) continue;
    for (const form of forms) out.add(expanded.replaceAll(plain, form));
  }
  /* "الجامعة" and "جامعة" are the same place; the article is dropped once, and
     the spelling without it is searched too. */
  for (const value of [...out]) {
    if (value.startsWith('ال') && value.length > 4) out.add(value.slice(2));
  }
  return [...out].filter((value) => value.length > 0).slice(0, 14);
}

/** A wall-clock time in Cairo, written the way a person reads it. */
export function cairoLabel(value: Date): string {
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    timeZone: 'Africa/Cairo',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(value);
}
