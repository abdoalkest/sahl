import { ApiRequestError } from './api';

/**
 * Which box is wrong, said by name.
 *
 * The API refuses a request with the fields it did not accept, and the screen
 * used to answer every one of them with "check the details and try again" -
 * which tells a student nothing and reads as a broken form (review, 25 Dec
 * 2026). The field the API named is shown in the student's own words.
 */
const FIELDS: Record<string, [string, string]> = {
  contactPhone: ['رقم الموبايل', 'phone number'],
  phone: ['رقم الموبايل', 'phone number'],
  viewingAt: ['ميعاد المعاينة', 'viewing time'],
  viewingSlotId: ['ميعاد المعاينة', 'viewing time'],
  preferredMoveIn: ['تاريخ السكن', 'move-in date'],
  message: ['الرسالة', 'message'],
  note: ['الملاحظة', 'note'],
  address: ['العنوان', 'address'],
  line1: ['العنوان', 'address line'],
  area: ['المنطقة', 'area'],
  city: ['المدينة', 'city'],
  quantity: ['الكمية', 'quantity'],
  couponCode: ['كود الخصم', 'coupon code'],
  seats: ['عدد المقاعد', 'seats'],
  moveIn: ['تاريخ السكن', 'move-in date'],
};

/** The first field the API refused, as a sentence for the screen. */
export function fieldProblem(error: unknown, ar: boolean): string | null {
  if (!(error instanceof ApiRequestError) || error.code !== 'VALIDATION_ERROR') return null;
  const details = error.details;
  if (!Array.isArray(details) || details.length === 0) return null;
  const first = details[0] as { path?: unknown; message?: unknown };
  const path = Array.isArray(first.path) ? first.path.map(String) : [];
  const key = path[path.length - 1] ?? '';
  const label = FIELDS[key];
  if (!label) {
    return ar ? 'فيه خانة في الفورم محتاجة مراجعة.' : 'One field in the form needs a look.';
  }
  return ar
    ? `الخانة «${label[0]}» محتاجة مراجعة.`
    : `Check the ${label[1]} field.`;
}
