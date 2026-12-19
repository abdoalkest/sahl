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
  'el gharbeya': 'الغربية',
  'kafr el zayat': 'كفر الزيات',
  'el mahalla el kubra': 'المحلة الكبرى',
};

function one(part: string): string {
  const key = part.trim().toLowerCase().replace(/\s+/g, ' ');
  return DISTRICTS[key] ?? part.trim();
}

/** The label for an area, district or address, in the language on screen. */
export function placeLabel(value: string | null | undefined, locale: string): string {
  if (!value) return '';
  if (locale !== 'ar') return value;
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
