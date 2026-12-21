import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ROLE_HOME_PATH, type Role } from '@sahl/shared';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { catalogRequest } from '../../lib/api';
import { Logo, PreviewBar } from './Shell';

/* The site's own destinations, the same ones the public header carries. The
   admin and provider screens had no way back to the site except signing out, and
   the owner's note on the admin page was exactly that: no nav. */
const SITE_LINKS = [
  { to: '/', key: 'nav.home' as const },
  { to: '/services', key: 'nav.services' as const },
  { to: '/offers', key: 'nav.offers' as const },
  { to: '/cafes', key: 'nav.cafes' as const },
  { to: '/housing', key: 'nav.housing' as const },
] as const;

const PREVIEW_ROLE_LABEL: Record<string, { ar: string; en: string }> = {
  STUDENT: { ar: 'طالب', en: 'Student' },
  PROPERTY_OWNER: { ar: 'صاحب سكن', en: 'Property owner' },
  DRIVER: { ar: 'سواق', en: 'Driver' },
  RESTAURANT_OWNER: { ar: 'صاحب محل', en: 'Business owner' },
};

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
  initials?: string;
  status?: { text: string; tone: 'ok' | 'warn' | 'quiet'; to?: string };
  children: ReactNode;
}) {
  const { locale, toggleLocale, t } = useLocale();
  const { state, signOut } = useAuth();
  const account = state.status === 'signedIn' ? state.me.user : null;
  const previewing = state.status === 'signedIn' ? Boolean(state.me.preview) : false;

  return (
    <div className="ops">
      {/* The provider screens are where an owner preview lands, so the bar that
          says "this is a preview, here is the way back" has to be here too. */}
      <PreviewBar />
      <header className="ops__top">
        <Logo size="sm" />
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

      <nav className="ops__nav" aria-label={t('nav.home')}>
        <div className="ops__navlinks">
          {SITE_LINKS.map((link) => (
            <Link key={link.to} to={link.to} className="ops__navlink">
              {t(link.key)}
            </Link>
          ))}
        </div>
        {account?.role === 'ADMIN' && !previewing && (
          <label className="ops__preview">
            <span>{locale === 'ar' ? 'معاينة كـ' : 'Preview as'}</span>
            <select
              defaultValue=""
              onChange={async (event) => {
                const wanted = event.target.value as Role | '';
                if (!wanted) return;
                event.target.value = '';
                await catalogRequest('/admin/preview/start', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ role: wanted }),
                });
                window.location.href = ROLE_HOME_PATH[wanted];
              }}
            >
              <option value="">{locale === 'ar' ? 'اختار الدور' : 'Choose a role'}</option>
              {Object.entries(PREVIEW_ROLE_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {locale === 'ar' ? label.ar : label.en}
                </option>
              ))}
            </select>
          </label>
        )}
      </nav>

      <main className="ops__body">
        <div className="ops__head">
          <p className="ops__eyebrow">{eyebrow}</p>
          <h1 className="ops__name">
            {initials ? <span className="ops__initial" aria-hidden="true">{initials}</span> : null}
            {title}
          </h1>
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
