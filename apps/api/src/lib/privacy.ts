/**
 * What a stranger may read of a person's name.
 *
 * A full name beside a review of a flat, or beside a driver's trip, ties a
 * person to an address or a journey (review, 23 Dec 2026). The public pages
 * show the first name and the first letter of the rest; the owner and the desk
 * still see the whole name on their own screens.
 */
export function publicName(fullName: string | null | undefined): string {
  const clean = (fullName ?? '').trim().replace(/\s+/g, ' ');
  if (clean.length === 0) return '';
  const parts = clean.split(' ');
  if (parts.length === 1) return parts[0]!;
  const last = parts[parts.length - 1]!;
  return `${parts[0]} ${last.slice(0, 1)}.`;
}

/** A plate a stranger can quote to the office but cannot copy: the letters stay,
 *  the middle of the number is hidden. */
export function publicPlate(plate: string | null | undefined): string | null {
  const clean = (plate ?? '').trim();
  if (clean.length === 0) return null;
  if (clean.length <= 4) return `${clean.slice(0, 1)}•••`;
  return `${clean.slice(0, 2)}••${clean.slice(-1)}`;
}
