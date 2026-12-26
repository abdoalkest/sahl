import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocale } from '../../i18n/LocaleContext';

/**
 * The question before leaving.
 *
 * It used to be a line of text and two small buttons inside the top bar, which
 * read as clutter rather than as a decision. A small card over the page says what
 * is about to happen, and the two answers are big enough to hit
 * (owner, 23 Dec 2026).
 */
export function SignOutDialog({
  open,
  leaving,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  leaving: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { locale } = useLocale();
  const ar = locale === 'ar';
  const confirmRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKey);
    confirmRef.current?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  /* Rendered on the document, not inside the desk: a fixed overlay inside a
     container that creates its own stacking context drew behind the header and
     the button under it never received the click — sign-out did nothing for a
     landlord and a driver while it worked for a student (owner, 25 Dec 2026). */
  return createPortal(
    <div className="outdialog" role="presentation" onClick={onCancel}>
      <div
        className="outdialog__card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="outdialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="outdialog__title" id="outdialog-title">
          {ar ? 'متأكد إنك عايز تخرج؟' : 'Sure you want to sign out?'}
        </h2>
        <p className="outdialog__body">
          {ar ? 'هترجع لصفحة البداية، وهتحتاج تدخل تاني لو رجعت.' : 'You will go back to the front page and need to sign in again.'}
        </p>
        <div className="outdialog__row">
          <button type="button" className="outdialog__btn" onClick={onCancel} disabled={leaving}>
            {ar ? 'لأ، خليني' : 'No, stay'}
          </button>
          <button type="button" className="outdialog__btn outdialog__btn--danger" onClick={onConfirm} disabled={leaving} ref={confirmRef}>
            {leaving ? (ar ? 'بنخرج…' : 'Signing out…') : ar ? 'اخرج' : 'Sign out'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
