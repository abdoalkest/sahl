import { useLocale } from '../../i18n/LocaleContext';

/**
 * The eye inside a password field (owner, 22 Dec 2026).
 *
 * An open eye means the words are visible, a crossed eye means they are hidden.
 * No word, no border: the icon sits at the end of the field and the label is for
 * a screen reader only.
 */
export function PasswordReveal({ shown, onToggle }: { shown: boolean; onToggle: () => void }) {
  const { locale } = useLocale();
  const label = shown
    ? locale === 'ar'
      ? 'إخفاء كلمة المرور'
      : 'Hide the password'
    : locale === 'ar'
      ? 'إظهار كلمة المرور'
      : 'Show the password';
  return (
    <button type="button" className="auth__reveal" onClick={onToggle} aria-pressed={shown} aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" width="19" height="19" fill="none" aria-hidden="true">
        <path
          d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="12" r="3.1" stroke="currentColor" strokeWidth="1.6" />
        {!shown && <path d="M4 20 20 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />}
      </svg>
    </button>
  );
}
