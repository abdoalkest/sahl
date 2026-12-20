/**
 * Words the four provider screens share: status names, roles, documents, and the
 * two date shapes they use. Kept out of the pages so a status can never read two
 * different ways on two screens.
 */
import { isolate } from './format';

type Pair = readonly [string, string];
export type Locale = 'ar' | 'en';

/**
 * A car's colour is a code, not a word somebody typed: the same car has to read
 * "White" in English and "أبيض" in Arabic, and a report has to be able to count
 * it. The list is the one the form offers.
 */
export const VEHICLE_COLOR: Record<string, Pair> = {
  WHITE: ['أبيض', 'White'],
  SILVER: ['فضي', 'Silver'],
  GREY: ['رمادي', 'Grey'],
  BLACK: ['أسود', 'Black'],
  RED: ['أحمر', 'Red'],
  BLUE: ['أزرق', 'Blue'],
  GREEN: ['أخضر', 'Green'],
  BEIGE: ['بيج', 'Beige'],
  BROWN: ['بني', 'Brown'],
  YELLOW: ['أصفر', 'Yellow'],
  GOLD: ['ذهبي', 'Gold'],
  OTHER: ['لون تاني', 'Other'],
};

export const VEHICLE_COLOR_CODES = Object.keys(VEHICLE_COLOR);

export const TRIP: Record<string, Pair> = {
  DRAFT: ['مسودة', 'Draft'],
  PUBLISHED: ['منشورة', 'Published'],
  FULL: ['مكتملة المقاعد', 'Full'],
  CANCELLED: ['ملغية', 'Cancelled'],
  COMPLETED: ['خلصت', 'Completed'],
};

export const BOOKING: Record<string, Pair> = {
  REQUESTED: ['مستني ردك', 'Waiting on you'],
  ACCEPTED: ['مقبول', 'Accepted'],
  REJECTED: ['مرفوض', 'Rejected'],
  CANCELLED_BY_STUDENT: ['الطالب لغى', 'Cancelled by student'],
  CANCELLED_BY_DRIVER: ['لغيتها', 'Cancelled by you'],
  COMPLETED: ['خلصت', 'Completed'],
  NO_SHOW: ['الطالب مجاش', 'No show'],
};

export const PROPERTY: Record<string, Pair> = {
  DRAFT: ['مسودة', 'Draft'],
  PENDING_REVIEW: ['تحت المراجعة', 'In review'],
  AVAILABLE: ['منشورة', 'Published'],
  RESERVED: ['محجوزة', 'Reserved'],
  UNAVAILABLE: ['مقفولة', 'Closed'],
  REJECTED: ['مرفوضة', 'Rejected'],
  SUSPENDED: ['موقوفة', 'Suspended'],
};

export const HOUSING: Record<string, Pair> = {
  SUBMITTED: ['طلب جديد', 'New request'],
  VIEWED: ['اتشاف', 'Seen'],
  ACCEPTED: ['مقبول', 'Accepted'],
  DECLINED: ['مرفوض', 'Declined'],
  WITHDRAWN: ['الطالب سحبه', 'Withdrawn'],
  COMPLETED: ['خلص', 'Completed'],
};

export const ORDER: Record<string, Pair> = {
  NEW: ['وصل جديد', 'New'],
  ACCEPTED: ['مقبول', 'Accepted'],
  PREPARING: ['بيتجهز', 'Preparing'],
  READY: ['جاهز', 'Ready'],
  OUT_FOR_DELIVERY: ['في الطريق', 'On the way'],
  COMPLETED: ['خلص', 'Completed'],
  CANCELLED: ['ملغي', 'Cancelled'],
};

export const RESERVATION: Record<string, Pair> = {
  REQUESTED: ['مستني تأكيدك', 'Waiting on you'],
  CONFIRMED: ['متأكد', 'Confirmed'],
  SEATED: ['قاعدين', 'Seated'],
  DECLINED: ['اعتذرت عنه', 'Declined'],
  CANCELLED_BY_STUDENT: ['الطالب لغاه', 'Cancelled by student'],
  CANCELLED_BY_RESTAURANT: ['اتلغى', 'Cancelled by you'],
  NO_SHOW: ['محدش جه', 'No show'],
  COMPLETED: ['خلص', 'Done'],
};

export const OFFER: Record<string, Pair> = {
  DRAFT: ['مسودة', 'Draft'],
  PENDING_APPROVAL: ['مستني الموافقة', 'Awaiting approval'],
  APPROVED: ['منشور', 'Published'],
  REJECTED: ['مرفوض', 'Rejected'],
  EXPIRED: ['خلص وقته', 'Expired'],
  SUSPENDED: ['موقوف', 'Suspended'],
};

export const VERIFICATION: Record<string, Pair> = {
  NOT_SUBMITTED: ['التوثيق مش مبعت', 'Verification not sent'],
  PENDING_REVIEW: ['التوثيق تحت المراجعة', 'Verification in review'],
  UNDER_REVIEW: ['التوثيق تحت المراجعة', 'Verification in review'],
  ADDITIONAL_DOCUMENTS_REQUIRED: ['ناقص مستندات', 'Documents missing'],
  VERIFIED: ['موثّق', 'Verified'],
  REJECTED: ['التوثيق مرفوض', 'Verification rejected'],
  SUSPENDED: ['موقوف', 'Suspended'],
};

export const COMPLAINT: Record<string, Pair> = {
  OPEN: ['مفتوحة', 'Open'],
  IN_REVIEW: ['تحت المراجعة', 'In review'],
  RESOLVED: ['اتحلت', 'Answered'],
  CLOSED: ['مقفولة', 'Closed'],
  REJECTED: ['مرفوضة', 'Rejected'],
};

export const COMPLAINT_CATEGORY: Record<string, Pair> = {
  ORDER: ['أوردر', 'An order'],
  RIDE: ['رحلة', 'A ride'],
  HOUSING: ['سكن', 'Housing'],
  RESERVATION: ['حجز ترابيزة', 'A table booking'],
  ACCOUNT: ['الحساب', 'My account'],
  PAYMENT: ['الدفع', 'A payment'],
  OTHER: ['حاجة تانية', 'Something else'],
};

export const ROLE: Record<string, Pair> = {
  DRIVER: ['سواق', 'Driver'],
  PROPERTY_OWNER: ['صاحب سكن', 'Property owner'],
  RESTAURANT_OWNER: ['صاحب مطعم', 'Restaurant owner'],
  STUDENT: ['طالب', 'Student'],
  ADMIN: ['إدارة', 'Admin'],
};

export const DOCUMENT: Record<string, Pair> = {
  NATIONAL_ID_FRONT: ['البطاقة الشخصية', 'National ID'],
  NATIONAL_ID_BACK: ['ظهر البطاقة', 'National ID (back)'],
  DRIVING_LICENSE: ['رخصة القيادة', 'Driving licence'],
  VEHICLE_REGISTRATION: ['رخصة السيارة', 'Vehicle registration'],
  PROPERTY_DEED: ['ملكية العقار', 'Ownership paper'],
  COMMERCIAL_REGISTER: ['السجل التجاري', 'Commercial register'],
  TAX_CARD: ['البطاقة الضريبية', 'Tax card'],
};

/** The words for a housing unit's own fields, kept here with the statuses. */
export const PROPERTY_TYPE: Record<string, Pair> = {
  FULL_APARTMENT: ['شقة كاملة', 'Whole flat'],
  ROOM: ['أوضة', 'A room'],
  SHARED_HOUSING: ['سكن مشترك', 'Shared housing'],
};

export const FURNISHING: Record<string, Pair> = {
  FURNISHED: ['مفروشة', 'Furnished'],
  SEMI_FURNISHED: ['نصف مفروشة', 'Semi furnished'],
  UNFURNISHED: ['من غير فرش', 'Unfurnished'],
};

export const BUSINESS_TYPE: Record<string, Pair> = {
  RESTAURANT: ['مطعم', 'Restaurant'],
  CAFE: ['كافيه', 'Cafe'],
  JUICE: ['عصير', 'Juice bar'],
  BAKERY: ['مخبز', 'Bakery'],
  OTHER: ['حاجة تانية', 'Something else'],
};

/**
 * Area codes and the English spellings owners type, in one place. A code that
 * reaches a screen without a word here would print raw, so the codes the
 * catalogue filters with are all listed.
 */
export const AREA: Record<string, Pair> = {
  CENTER: ['وسط طنطا', 'Central Tanta'],
  EL_GEISH: ['شارع الجيش', 'El Geish'],
  EL_BAHR: ['شارع البحر', 'El Bahr'],
  SAEED: ['شارع سعيد', 'Saeed'],
  SIDI_ABDEL_RAHMAN: ['سيدي عبد الرحمن', 'Sidi Abdel Rahman'],
  EL_MAHATTA: ['المحطة', 'El Mahatta'],
  EL_HADBA: ['الهدبة', 'El Hadba'],
  EL_MOTAMAYEZ: ['المتميز', 'El Motamayez'],
  KAFR_ESSAM: ['كفر عصام', 'Kafr Essam'],
  TANTA_UNIVERSITY: ['جامعة طنطا', 'Tanta University'],
};

export function word(map: Record<string, Pair>, key: string, locale: Locale): string {
  return map[key]?.[locale === 'ar' ? 0 : 1] ?? key;
}

/** Hours and minutes, Western digits, with the Arabic morning/evening mark. */
export function clock(iso: string, locale: Locale): { time: string; meridiem: string } {
  const parts = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(new Date(iso));
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '';
  const period = parts.find((part) => part.type === 'dayPeriod')?.value ?? '';
  const morning = /^(am|a\.m\.)$/i.test(period.trim()) || period.includes('ص');
  return { time: `${hour}:${minute}`, meridiem: morning ? (locale === 'ar' ? 'ص' : 'am') : locale === 'ar' ? 'م' : 'pm' };
}

export function dayLine(iso: string, locale: Locale): string {
  return isolate(
    new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(new Date(iso)),
  );
}

/** Arabic counts that agree with the number instead of reading as a template. */
function count(value: number, one: string, two: string, few: string, many: string): string {
  if (value === 1) return one;
  if (value === 2) return two;
  if (value >= 3 && value <= 10) return few;
  return many;
}

/** How long a row has been sitting there, in whole hours once it passes one. */
export function waited(iso: string, locale: Locale): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 60) {
    return locale === 'ar'
      ? `مستني من ${minutes} ${count(minutes, 'دقيقة', 'دقيقتين', 'دقايق', 'دقيقة')}`
      : `waiting ${minutes} min`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return locale === 'ar'
      ? `مستني من ${hours} ${count(hours, 'ساعة', 'ساعتين', 'ساعات', 'ساعة')}`
      : `waiting ${hours} h`;
  }
  const days = Math.round(hours / 24);
  return locale === 'ar'
    ? `مستني من ${days} ${count(days, 'يوم', 'يومين', 'أيام', 'يوم')}`
    : `waiting ${days} d`;
}

/** A phone number kept in reading order inside an Arabic sentence. */
export function phone(value: string | null | undefined): string {
  return value ? `\u2066${value}\u2069` : '—';
}

export function today(locale: Locale): string {
  return dayLine(new Date().toISOString(), locale);
}
