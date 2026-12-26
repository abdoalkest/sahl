/**
 * One quiet line that says the catalogue is showing sample listings while shops
 * and owners finish onboarding. It is here rather than on every card: a badge on
 * thirty-two cards says the same thing thirty-two times and makes a finished page
 * look like a demo (owner decision, 22 Dec 2026). Turn SHOW_SAMPLE_NOTE off and
 * the line disappears from every catalogue page at once.
 */
export const SHOW_SAMPLE_NOTE = false;

export const SAMPLE_NOTE = {
  ar: 'العروض دي بيانات تجريبية لحد ما المحلات وأصحاب الوحدات يخلصوا التسجيل.',
  en: 'Sample listings shown while shops and owners finish onboarding.',
} as const;
