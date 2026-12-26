import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ROLE_HOME_PATH, type Role } from '@sahl/shared';
import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { NotificationBell } from './NotificationBell';
import { CloseIcon, GlobeIcon, MenuIcon } from '../icons';
import { useAuth } from '../../auth/AuthContext';
import { SignOutDialog } from './SignOutDialog';
import { catalogRequest } from '../../lib/api';
import { Logo, PreviewBar, SITE_DESTINATIONS } from './Shell';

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
  const navigate = useNavigate();
  const [navOpen, setNavOpen] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [leaving, setLeaving] = useState(false);
  /* The drawer is a panel over the page: the page holds still, Esc closes it. */
  useEffect(() => {
    document.body.style.overflow = navOpen ? 'hidden' : '';
    if (!navOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setNavOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [navOpen]);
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
          {/* A booking that arrives is the whole of a driver's day, and it was
              the one desk with no bell: the notice existed and nobody saw it
              (owner, 25 Dec 2026). */}
          <NotificationBell />
          <button
            type="button"
            className="sahl-langbtn sahl-langbtn--compact"
            onClick={toggleLocale}
            aria-label={`${t('nav.languageSwitch')} — ${locale === 'ar' ? 'English' : 'العربية'}`}
            title={`${t('nav.languageSwitch')} — ${locale === 'ar' ? 'English' : 'العربية'}`}
          >
            <GlobeIcon size={17} />
            <span className="sahl-langbtn__label" lang={locale === 'ar' ? 'ar' : 'en'}>
              {locale === 'ar' ? 'عربي' : 'EN'}
            </span>
          </button>
          <button type="button" className="ops__out" onClick={() => setConfirmOut(true)}>
            {locale === 'ar' ? 'خروج' : 'Sign out'}
          </button>
          {/* One button on a phone: the site links and sign-out sit behind it,
              so the bar stays a single line (owner, 23 Dec 2026). */}
          <button
            type="button"
            className="ops__burger"
            aria-label={navOpen ? (locale === 'ar' ? 'اقفل الليستة' : 'Close the menu') : (locale === 'ar' ? 'افتح الليستة' : 'Open the menu')}
            aria-expanded={navOpen}
            aria-controls="ops-drawer"
            onClick={() => setNavOpen((value) => !value)}
          >
            {navOpen ? <CloseIcon size={20} /> : <MenuIcon size={20} />}
          </button>
        </div>
      </header>

      {navOpen && (
        <div className="ops__drawerwrap">
          <button
            type="button"
            className="ops__scrim"
            aria-label={locale === 'ar' ? 'اقفل الليستة' : 'Close the menu'}
            onClick={() => setNavOpen(false)}
          />
          <aside className="ops__drawer" id="ops-drawer" role="dialog" aria-modal="true" aria-label={locale === 'ar' ? 'أقسام الموقع' : 'Sections'}>
            <div className="ops__drawerhead">
              <Logo size="sm" />
              <button type="button" className="ops__drawerclose" aria-label={locale === 'ar' ? 'اقفل الليستة' : 'Close the menu'} onClick={() => setNavOpen(false)}>
                <CloseIcon size={20} />
              </button>
            </div>
            <nav className="ops__drawernav">
              {SITE_DESTINATIONS.map((link) => (
                <Link key={link.to} to={link.to} className="ops__drawerlink" onClick={() => setNavOpen(false)}>
                  {t(link.key)}
                </Link>
              ))}
              {/* The role's own screen, after the site's places. */}
              {account && (
                <Link to={ROLE_HOME_PATH[account.role]} className="ops__drawerlink" onClick={() => setNavOpen(false)}>
                  {locale === 'ar' ? 'لوحتي' : 'My dashboard'}
                </Link>
              )}
            </nav>
            <div className="ops__drawerfoot">
              <button type="button" className="ops__drawersignout" onClick={() => { setNavOpen(false); setConfirmOut(true); }}>
                {locale === 'ar' ? 'خروج' : 'Sign out'}
              </button>
            </div>
          </aside>
        </div>
      )}

      <nav className="ops__nav" aria-label={t('nav.home')}>
        <div className="ops__navlinks">
          {SITE_LINKS.map((link) => (
            <Link key={link.to} to={link.to} className="ops__navlink">
              {t(link.key)}
            </Link>
          ))}
        </div>
        {/* The role switcher is gone: the desk does not choose a role to look
            at, it works (owner, 22 Dec 2026). */}
      </nav>

      <main className="ops__body">
        <div className="ops__head">
          <p className="ops__eyebrow">{eyebrow}</p>
          {/* The letter is drawn by CSS from data-initial: a reader that reads
              the heading text used to hear the first letter twice. */}
          <h1 className={`ops__name${initials ? ' ops__name--initial' : ''}`} data-initial={initials || undefined}>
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
      <SignOutDialog
        open={confirmOut}
        leaving={leaving}
        onCancel={() => setConfirmOut(false)}
        onConfirm={async () => {
          setLeaving(true);
          navigate('/', { replace: true });
          await signOut();
        }}
      />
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
