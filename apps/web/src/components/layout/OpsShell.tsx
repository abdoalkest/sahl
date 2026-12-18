import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';

/**
 * The frame the four provider screens share: a thin top line, a name set in the
 * display face, one medallion, and the page below. No sidebar, no stat cards:
 * the numbers are set as type, and the one thing that matters now gets an arch.
 */
export function OpsShell({
  eyebrow,
  title,
  meta,
  initials,
  status,
  children,
}: {
  eyebrow: string;
  title: string;
  meta: ReactNode;
  initials: string;
  status?: { text: string; tone: 'ok' | 'warn' | 'quiet'; to?: string };
  children: ReactNode;
}) {
  const { locale, toggleLocale } = useLocale();
  const { signOut } = useAuth();

  return (
    <div className="ops">
      <header className="ops__top">
        <Link className="ops__mark" to="/">
          {locale === 'ar' ? 'سهل' : 'SAHL'}
        </Link>
        <span className="ops__role">{eyebrow}</span>
        <div className="ops__topside">
          <button type="button" className="ops__lang" onClick={toggleLocale}>
            {locale === 'ar' ? 'EN' : 'AR'}
          </button>
          <button type="button" className="ops__out" onClick={() => void signOut()}>
            {locale === 'ar' ? 'خروج' : 'Sign out'}
          </button>
        </div>
      </header>

      <main className="ops__body">
        <div className="ops__head">
          <span className="ops__medal" aria-hidden="true">
            {initials}
          </span>
          <p className="ops__eyebrow">{eyebrow}</p>
          <h1 className="ops__name">{title}</h1>
          <div className="ops__meta">
            {meta}
            {status &&
              (status.to ? (
                <Link className={`ops__pill ops__pill--${status.tone}`} to={status.to}>
                  <i aria-hidden="true" />
                  {status.text}
                </Link>
              ) : (
                <span className={`ops__pill ops__pill--${status.tone}`}>
                  <i aria-hidden="true" />
                  {status.text}
                </span>
              ))}
          </div>
        </div>
        {children}
      </main>
    </div>
  );
}

export function OpsSection({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section className="ops__sec">
      <div className="ops__sechead">
        <h2>{title}</h2>
        {note && <span className="ops__secnote">{note}</span>}
      </div>
      {children}
    </section>
  );
}

export function OpsEmpty({ title, note }: { title: string; note?: string }) {
  return (
    <div className="ops__empty">
      <b>{title}</b>
      {note && <span>{note}</span>}
    </div>
  );
}
