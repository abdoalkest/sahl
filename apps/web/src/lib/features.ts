/**
 * A listing stores its facilities as short keys (`WIFI`, `AIR_CONDITIONING`) or
 * as a sentence the owner typed. A key is not a word to show a reader: it is
 * upper case and it is English on the Arabic page. This turns a key into the
 * label for the language on screen and drops anything with no value, so an
 * empty chip never appears (review, 22 Dec 2026).
 */
const LABELS: Record<string, { ar: string; en: string }> = {
  WIFI: { ar: 'واي فاي', en: 'Wi-Fi' },
  KITCHEN: { ar: 'مطبخ', en: 'Kitchen' },
  POWER: { ar: 'كهربا', en: 'Power outlets' },
  POWER_OUTLETS: { ar: 'كهربا', en: 'Power outlets' },
  AIR_CONDITIONING: { ar: 'تكييف', en: 'Air conditioning' },
  AC: { ar: 'تكييف', en: 'Air conditioning' },
  HEATING: { ar: 'تدفئة', en: 'Heating' },
  WASHING_MACHINE: { ar: 'غسالة', en: 'Washing machine' },
  WASHER: { ar: 'غسالة', en: 'Washing machine' },
  FRIDGE: { ar: 'تلاجة', en: 'Fridge' },
  REFRIGERATOR: { ar: 'تلاجة', en: 'Fridge' },
  FURNISHED: { ar: 'مفروشة', en: 'Furnished' },
  PRIVATE_BATHROOM: { ar: 'حمام خاص', en: 'Private bathroom' },
  BATHROOM: { ar: 'حمام', en: 'Bathroom' },
  BALCONY: { ar: 'بلكونة', en: 'Balcony' },
  ELEVATOR: { ar: 'أسانسير', en: 'Lift' },
  LIFT: { ar: 'أسانسير', en: 'Lift' },
  QUIET: { ar: 'هادية', en: 'Quiet' },
  PARKING: { ar: 'مكان للركن', en: 'Parking' },
  SECURITY: { ar: 'أمن', en: 'Security' },
  NEAR_UNIVERSITY: { ar: 'قريب من الجامعة', en: 'Near the university' },
  GAS: { ar: 'غاز', en: 'Gas' },
  WATER: { ar: 'مياه', en: 'Water' },
  DESK: { ar: 'مكتب', en: 'Desk' },
  PRINTER: { ar: 'طابعة', en: 'Printer' },
  MEETING_ROOM: { ar: 'قاعة اجتماعات', en: 'Meeting room' },
  GROUP_ROOM: { ar: 'أوضة جماعية', en: 'Group room' },
};

const humanise = (value: string) =>
  value
    .toLowerCase()
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((word, index) => (index === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(' ');

export function featureLabel(value: string | null | undefined, locale: 'ar' | 'en'): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const key = trimmed.toUpperCase().replace(/[\s-]+/g, '_');
  const known = LABELS[key];
  if (known) return known[locale];
  /* An unknown all-caps key still reads better as words than as a code. */
  if (/^[A-Z0-9_ -]+$/.test(trimmed) && trimmed.length > 2) return humanise(trimmed);
  return trimmed;
}
