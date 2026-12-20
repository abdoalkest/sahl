/**
 * Place names are entered by owners in whatever script they type, so a record
 * can hold "El Geish" while the page is Arabic. This maps the known Tanta
 * districts and university areas to their Arabic label for display, and leaves
 * anything unrecognised exactly as the record holds it. The stored value is
 * never rewritten: only the label the reader sees changes.
 */
const DISTRICTS: Record<string, string> = {
  'el geish': 'شارع الجيش',
  'el-geish': 'شارع الجيش',
  geish: 'شارع الجيش',
  'el bahr': 'شارع البحر',
  'el-bahr': 'شارع البحر',
  bahr: 'شارع البحر',
  'saeed': 'شارع سعيد',
  'el saeed': 'شارع سعيد',
  'sidi abd el rahman': 'سيدي عبد الرحمن',
  'sidi abdel rahman': 'سيدي عبد الرحمن',
  'sidi abdelrahman': 'سيدي عبد الرحمن',
  'sidi abd elrahman': 'سيدي عبد الرحمن',
  'el mahatta': 'المحطة',
  mahatta: 'المحطة',
  'el mahatta el gedida': 'المحطة الجديدة',
  'hassan radwan': 'حسن رضوان',
  'el saba banat': 'السبع بنات',
  'saba banat': 'السبع بنات',
  'el galaa': 'الجلاء',
  galaa: 'الجلاء',
  'el motamayez': 'المتميز',
  motamayez: 'المتميز',
  'el salam': 'السلام',
  salam: 'السلام',
  'el zohour': 'الزهور',
  zohour: 'الزهور',
  'el hadba': 'الهدبة',
  'kafr essam': 'كفر عصام',
  'el gharbeya': 'الغربية',
  'tanta university': 'جامعة طنطا',
  'university': 'الجامعة',
  'tanta': 'طنطا',
  'el mahalla el kubra': 'المحلة الكبرى',
  'kafr el zayat': 'كفر الزيات',
};

const CITIES: Record<string, string> = {
  tanta: 'طنطا',
  cairo: 'القاهرة',
  alexandria: 'الإسكندرية',
  'el mahalla': 'المحلة',
  mahalla: 'المحلة',
  'el gharbeya': 'الغربية',
  'kafr el zayat': 'كفر الزيات',
  'el mahalla el kubra': 'المحلة الكبرى',
};

import { AREA } from './opsText';

const titleCase = (value: string) => value.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

/**
 * The other direction: an owner may type the district in Arabic, and the English
 * page should still read "Tanta", not the Arabic word.
 */
const ARABIC_TO_LATIN: Record<string, string> = {};
for (const [latin, arabic] of Object.entries(DISTRICTS)) {
  if (!ARABIC_TO_LATIN[arabic]) ARABIC_TO_LATIN[arabic] = titleCase(latin);
}
for (const [latin, arabic] of Object.entries(CITIES)) {
  if (!ARABIC_TO_LATIN[arabic]) ARABIC_TO_LATIN[arabic] = titleCase(latin);
}

function one(part: string): string {
  const trimmed = part.trim();
  const code = AREA[trimmed.toUpperCase().replace(/[\s-]+/g, '_')];
  if (code) return code[0];
  const key = trimmed.toLowerCase().replace(/\s+/g, ' ');
  return DISTRICTS[key] ?? trimmed;
}

/** The label for an area, district or address, in the language on screen. */
export function placeLabel(value: string | null | undefined, locale: string): string {
  if (!value) return '';
  if (locale !== 'ar') {
    const code = AREA[value.trim().toUpperCase().replace(/[\s-]+/g, '_')];
    if (code) return code[1];
    return value
      .split(',')
      .map((part) => ARABIC_TO_LATIN[part.trim()] ?? part.trim())
      .filter(Boolean)
      .join(', ');
  }
  // "El Geish, Tanta" is a district followed by its city.
  const parts = value.split(',').map((part) => part.trim()).filter(Boolean);
  const last: string = parts.length > 0 ? (parts[parts.length - 1] as string) : value;
  if (parts.length > 1) {
    const city = CITIES[last.toLowerCase()];
    const head = parts.slice(0, -1).map(one).join('، ');
    return city ? `${head}، ${city}` : `${head}، ${one(last)}`;
  }
  return one(last);
}
