/**
 * The platform's student discount on study spots. It is one rule the platform
 * sets, not a number each spot types in, so a spot can never quote a discount
 * the student will not get at the door. The desk sets it in the database and
 * every page reads the same value; the constant is only what a page shows while
 * the setting is still on its way (owner, 23 Dec 2026).
 */
export const STUDENT_DISCOUNT_FALLBACK = 10;

let cached: number | null = null;
let pending: Promise<number> | null = null;

export async function loadStudentDiscount(): Promise<number> {
  if (cached !== null) return cached;
  if (!pending) {
    pending = fetch('/api/v1/public/settings', { headers: { accept: 'application/json' } })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        const value = Number(body?.data?.studentDiscountPercent);
        cached = Number.isFinite(value) && value >= 0 && value <= 90 ? value : STUDENT_DISCOUNT_FALLBACK;
        return cached;
      })
      .catch(() => {
        cached = STUDENT_DISCOUNT_FALLBACK;
        return cached;
      });
  }
  return pending;
}
