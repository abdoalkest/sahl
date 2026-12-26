/**
 * A number written the way WhatsApp needs it: country code first, no plus, no
 * leading zero. Egyptian numbers are stored the way people write them
 * (01012345678, 0403335555), and a wa.me link built from that string opens
 * nothing at all — the button was there and did not work (owner, 25 Dec 2026).
 */
export function whatsappDigits(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/[^\d]/g, '');
  if (!digits) return null;
  if (digits.startsWith('20') && digits.length === 12) return digits;
  if (digits.startsWith('0')) return `20${digits.slice(1)}`;
  if (digits.length === 10 && digits.startsWith('1')) return `20${digits}`;
  return digits;
}
