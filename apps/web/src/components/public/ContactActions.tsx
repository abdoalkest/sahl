import { useLocale } from '../../i18n/LocaleContext';

/**
 * The three ways to reach the person behind a listing, in one row: WhatsApp with
 * the message already written, a phone call, and the number saved to the
 * address book. A student who has to copy a number into WhatsApp by hand is a
 * student who does not order (owner, 25 Dec 2026).
 */
export type ContactActionsProps = {
  /** Digits only, with the country code. Null when the provider hid it. */
  whatsapp: string | null;
  phone: string | null;
  /** What the message says: name, code, price. Written by the page. */
  message: string;
  /** The name to save in the address book, and the listing it belongs to. */
  contactName: string;
  contactNote?: string;
  /** Where the in-site chat lives, when the listing has one. */
  chatHref?: string | null;
  /** Who is on the other side: a driver, a shop, an owner. The line that says
      "no number published" has to name the right person (owner, 25 Dec 2026). */
  who?: 'driver' | 'shop' | 'owner';
};

/** A vCard the phone can open: saved as a real contact, no copy-paste. */
function vcard(name: string, phone: string, note?: string): string {
  const clean = phone.replace(/[^\d+]/g, '');
  return [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${name}`,
    `TEL;TYPE=CELL:${clean}`,
    note ? `NOTE:${note.replace(/\n/g, ' ')}` : '',
    'END:VCARD',
  ]
    .filter(Boolean)
    .join('\r\n');
}

export function ContactActions({ whatsapp, phone, message, contactName, contactNote, chatHref, who = 'owner' }: ContactActionsProps) {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const wa = whatsapp ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(message)}` : null;

  const saveContact = () => {
    if (!phone) return;
    const blob = new Blob([vcard(contactName, phone, contactNote)], { type: 'text/vcard;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${contactName.replace(/[\\/:*?"<>|]/g, '')}.vcf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  if (!wa && !phone) {
    return (
      <p className="contact__none">
        {who === 'driver'
          ? L('السواق مش ناشر رقمه — ابعته من الشات هنا وهيوصله.', 'The driver has not published a number. Write here and it reaches him.')
          : who === 'shop'
            ? L('المحل مش ناشر رقمه — ابعته من الشات هنا وهيوصله.', 'The shop has not published a number. Write here and it reaches them.')
            : L('صاحب المكان مش ناشر رقمه — ابعته من الشات هنا وهيوصله.', 'The owner has not published a number. Write here and it reaches them.')}
      </p>
    );
  }

  return (
    <div className="contact">
      {wa && (
        <a className="contact__btn contact__btn--wa" href={wa} target="_blank" rel="noreferrer">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor">
            <path d="M12 2a10 10 0 0 0-8.6 15L2 22l5.2-1.4A10 10 0 1 0 12 2Zm0 18a8 8 0 0 1-4.1-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8 8 0 1 1 12 20Zm4.5-5.7c-.2-.1-1.4-.7-1.6-.8s-.4-.1-.5.1-.6.8-.7 1-.3.2-.5.1a6.5 6.5 0 0 1-3.2-2.8c-.1-.2 0-.4.1-.5l.4-.5c.1-.2.1-.3 0-.5s-.6-1.4-.8-1.9-.3-.4-.5-.4h-.4a.9.9 0 0 0-.6.3 2.6 2.6 0 0 0-.8 1.9 4.5 4.5 0 0 0 .9 2.4 9.5 9.5 0 0 0 3.7 3.2c1.4.6 1.9.6 2.3.5a2.2 2.2 0 0 0 1.5-1 1.9 1.9 0 0 0 .1-1.1c0-.1-.2-.2-.4-.3Z" />
          </svg>
          {L('اطلب على واتساب', 'Order on WhatsApp')}
        </a>
      )}
      {phone && (
        <a className="contact__btn" href={`tel:${phone.replace(/[^\d+]/g, '')}`}>
          <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 5 5L14 13l5 2v3a2 2 0 0 1-2.2 2A16 16 0 0 1 3 6.2 2 2 0 0 1 5 4Z" />
          </svg>
          {L('اتصل', 'Call')}
        </a>
      )}
      {phone && (
        <button type="button" className="contact__btn" onClick={saveContact}>
          <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M12 5v10m0 0 4-4m-4 4-4-4M4 19h16" />
          </svg>
          {L('احفظ الرقم', 'Save number')}
        </button>
      )}
      {chatHref && (
        <a className="contact__btn contact__btn--chat" href={chatHref}>
          {L('شات جوه سهل', 'Chat on SAHL')}
        </a>
      )}
    </div>
  );
}
