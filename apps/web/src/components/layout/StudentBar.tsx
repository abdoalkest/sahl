import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { LanguageToggle, Logo, SITE_DESTINATIONS } from './Shell';
import { CloseIcon, MenuIcon, SearchIcon, UserIcon } from '../icons';
import { NotificationBell } from './NotificationBell';

/**
 * The bar every student screen wears.
 *
 * One line on a phone — the mark, then menu, search and language — and the
 * places behind the menu button. It was three different bars with three
 * different phones' worth of links (owner, 23 Dec 2026).
 */
export function StudentBar({ extra = [], label }: { extra?: Array<{ to: string; label: string }>; label?: string }) {
  const { locale, t } = useLocale();
  const { state, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const account = state.status === 'signedIn' ? state.me.user : null;
  const firstName = account?.fullName?.trim().split(/\s+/)[0] ?? '';

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open]);

  return (
    <>
      <header className="day__top">
        <Logo size="sm" />
        <nav className="day__nav" aria-label={L('أقسام الموقع', 'Sections')}>
          {SITE_DESTINATIONS.map((link) => (
            <NavLink key={link.to} to={link.to} className={({ isActive }) => `day__navlink${isActive ? ' is-active' : ''}`}>
              <span className="day__navlong">{t(link.key)}</span>
              <span className="day__navshort">{t(link.key)}</span>
            </NavLink>
          ))}
        </nav>
        <div className="day__topside">
          <Link to="/assistant" className="day__search" aria-label={L('بحث في سهل', 'Search SAHL')}>
            <SearchIcon size={17} />
          </Link>
          <Link to="/dashboard/student/profile" className="day__account" aria-label={L('البروفايل', 'Profile')}>
            <UserIcon size={16} />
            <span>{firstName || L('حسابي', 'My account')}</span>
          </Link>
        </div>
        <div className="day__topctl">
          <NotificationBell className="day__bell" />
          <LanguageToggle compact />
          <button type="button" className="day__signout" onClick={() => void signOut()}>
            {L('خروج', 'Sign out')}
          </button>
        </div>
        <button
          type="button"
          className="day__burger"
          aria-label={open ? L('اقفل الليستة', 'Close the menu') : L('افتح الليستة', 'Open the menu')}
          aria-expanded={open}
          aria-controls="day-drawer"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <CloseIcon size={20} /> : <MenuIcon size={20} />}
        </button>
      </header>

      {open && (
        <div className="day__drawerwrap">
          <button type="button" className="day__scrim" aria-label={L('اقفل الليستة', 'Close the menu')} onClick={() => setOpen(false)} />
          <aside className="day__drawer" id="day-drawer" role="dialog" aria-modal="true" aria-label={label ?? L('أقسام الموقع', 'Sections')}>
            <div className="day__drawerhead">
              <Logo size="sm" />
              <button type="button" className="day__drawerclose" aria-label={L('اقفل الليستة', 'Close the menu')} onClick={() => setOpen(false)}>
                <CloseIcon size={20} />
              </button>
            </div>
            <nav className="day__drawernav">
              {SITE_DESTINATIONS.map((link) => (
                <NavLink key={link.to} to={link.to} className="day__drawerlink" onClick={() => setOpen(false)}>
                  {t(link.key)}
                </NavLink>
              ))}
              <NavLink to="/dashboard/student/profile" className="day__drawerlink" onClick={() => setOpen(false)}>
                {L('حسابي', 'My account')}
              </NavLink>
              <NavLink to="/dashboard/student/requests" className="day__drawerlink" onClick={() => setOpen(false)}>
                {L('طلباتي', 'My requests')}
              </NavLink>
              <NavLink to="/dashboard/student/messages" className="day__drawerlink" onClick={() => setOpen(false)}>
                {L('الرسايل', 'Messages')}
              </NavLink>
              <NavLink to="/dashboard/student/reviews" className="day__drawerlink" onClick={() => setOpen(false)}>
                {L('تقييماتي', 'My reviews')}
              </NavLink>
              <NavLink to="/complaints" className="day__drawerlink" onClick={() => setOpen(false)}>
                {L('الشكاوى', 'Complaints')}
              </NavLink>
              {extra.map((item) => (
                <NavLink key={item.to} to={item.to} className="day__drawerlink" onClick={() => setOpen(false)}>
                  {item.label}
                </NavLink>
              ))}
            </nav>
            <div className="day__drawerfoot">
              <button type="button" className="day__drawersignout" onClick={() => void signOut()}>
                {L('خروج', 'Sign out')}
              </button>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
