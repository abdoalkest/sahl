import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ROLE_LABELS, SERVICE_CATALOGUE, type Role } from '@sahl/shared';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { SignOutDialog } from './SignOutDialog';
import { NotificationBell } from './NotificationBell';
import { catalogRequest } from '../../lib/api';
import { ROLE_HOME_PATH } from '@sahl/shared';
import {
  AlertIcon,
  BellIcon,
  BookIcon,
  BusIcon,
  SparkleIcon,
  ChartIcon,
  CheckIcon,
  ClockIcon,
  CloseIcon,
  FileIcon,
  GlobeIcon,
  HeartIcon,
  HomeIcon,
  MapPinIcon,
  InfoIcon,
  ListIcon,
  LogoutIcon,
  MenuIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  ShieldIcon,
  StoreIcon,
  TagIcon,
  UserIcon,
  UsersIcon,
} from '../icons';
import { Badge, Button, IconButton } from '../ui/primitives';
import { DASHBOARD_NAV, DASHBOARD_TITLE_KEY } from './dashboardNav';
import { useSceneMotion } from '../../pages/public/variants/motion';

/* ------------------------------------------------------------------ */
/* Logo                                                                */
/* ------------------------------------------------------------------ */

/**
 * The mark is a gate: a low wide arch standing clear of a broad orange
 * threshold. The gap between the two is what keeps it reading as a doorway at
 * 16px instead of a padlock. It is the same drawing in the header, the footer
 * and the favicon.
 * The lockup carries both names: the one you are reading in, then the other.
 */
export function Logo({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const { t, locale } = useLocale();
  return (
    <Link
      to="/"
      className={`sahl-logo sahl-logo--${size}`}
    >
      <span className="sahl-logo__mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="100%" height="100%" fill="none">
          <rect className="sahl-logo__tile" width="32" height="32" rx="9" />
          <path
            className="sahl-logo__glyph"
            d="M7.8 22.2V17.4a8.2 8.2 0 0 1 16.4 0v4.8"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <rect className="sahl-logo__bar" x="4.4" y="23.2" width="23.2" height="2.6" rx="1.3" />
        </svg>
      </span>
      <span className="sahl-logo__text">
        <span className="sahl-logo__name">{t('brand.name')}</span>
        {/* The second line is the name in the other script: Arabic under the
            Arabic wordmark, Latin under the Latin one. In English the mark is
            "SAHL" and nothing Arabic appears beside it (review, 23 Dec 2026). */}
        <span className="sahl-logo__tag" lang={locale === 'ar' ? 'en' : 'ar'} aria-hidden={locale !== 'ar'}>
          {locale === 'ar' ? 'SAHL' : ''}
        </span>
      </span>
    </Link>
  );
}

/* ------------------------------------------------------------------ */
/* Language toggle                                                     */
/* ------------------------------------------------------------------ */

/* Words, not a globe: the two languages are named, and the one you are not
   reading is the one you get (owner, 22 Dec 2026). */
export function LanguageToggle({ compact = false }: { compact?: boolean }) {
  const { t, locale, toggleLocale } = useLocale();
  /* One button with a globe on it, not two words separated by a slash: the
     language is a switch, and it should look like one (owner, 23 Dec 2026). */
  const current = locale === 'ar' ? 'عربي' : 'EN';
  const next = locale === 'ar' ? 'English' : 'العربية';
  return (
    <button
      type="button"
      className={`sahl-langbtn${compact ? ' sahl-langbtn--compact' : ''}`}
      onClick={toggleLocale}
      aria-label={locale === 'ar' ? `تغيير اللغة إلى ${next}` : `Switch the language to ${next}`}
      title={locale === 'ar' ? `تغيير اللغة إلى ${next}` : `Switch the language to ${next}`}
    >
      <GlobeIcon size={17} />
      <span className="sahl-langbtn__label" lang={locale === 'ar' ? 'ar' : 'en'}>
        {current}
      </span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Preview bar                                                         */
/* ------------------------------------------------------------------ */

/**
 * Shown for the whole time an admin is looking at the platform as a student.
 * It is deliberately the first thing on the page and it never scrolls away, so
 * nobody can forget which session they are in.
 */
export function PreviewBar() {
  const { state } = useAuth();
  const { locale } = useLocale();
  const [busy, setBusy] = useState(false);
  if (state.status !== 'signedIn' || !state.me.preview) return null;
  const back = async () => {
    setBusy(true);
    try {
      await catalogRequest('/admin/preview/end', { method: 'POST' });
      window.location.href = '/dashboard/admin';
    } finally {
      setBusy(false);
    }
  };
  const role = state.me.preview;
  const readOnly = role !== 'STUDENT';
  /* A support session is not a preview of a role: it is one person's account,
     opened to answer their question, and it says so (owner, 25 Dec 2026). */
  const support = 'impersonating' in state.me ? (state.me.impersonating as { reason: string | null } | null) : null;
  if (support) {
    return (
      <div className="previewbar previewbar--support" role="status">
        <span>
          {locale === 'ar'
            ? `انت داخل حساب المستخدم للمساعدة${support.reason ? `: ${support.reason}` : ''} — ممنوع الصرف أو الحذف أو تغيير بيانات الدخول، وصاحب الحساب اتبلغ.`
            : `You are inside this person's account to help${support.reason ? `: ${support.reason}` : ''} — no spending, deleting or credential changes, and the account holder has been told.`}
        </span>
        <button type="button" onClick={() => void back()} disabled={busy}>
          {busy ? '…' : locale === 'ar' ? 'اقفل الجلسة' : 'Close the session'}
        </button>
      </div>
    );
  }
  return (
    <div className="previewbar" role="status">
      <span>
        {locale === 'ar'
          ? `انت في وضع المعاينة كـ«${ROLE_LABELS[role][locale]}» — دي مش جلستك.${readOnly ? ' المعاينة دي قراءة بس.' : ''}`
          : `You are previewing as ${ROLE_LABELS[role].en.toLowerCase()}, not in your own session.${readOnly ? ' This preview is read only.' : ''}`}
      </span>
      <button type="button" onClick={() => void back()} disabled={busy}>
        {busy ? '…' : locale === 'ar' ? 'ارجع للأدمن' : 'Back to the admin desk'}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Public header                                                       */
/* ------------------------------------------------------------------ */

/** The bar a signed-in student reads: the site's own places, in the order they
 *  use them (owner, 22 Dec 2026). */
const STUDENT_BAR_LINKS = [
  { to: '/', key: 'nav.home' as const },
  { to: '/housing', key: 'nav.housing' as const },
  { to: '/cafes', key: 'nav.cafes' as const },
  { to: '/offers', key: 'nav.offers' as const },
  { to: '/transport', key: 'nav.transport' as const },
  { to: '/study-spots', key: 'nav.studySpots' as const },
] as const;

/** The site's places, one list for every drawer and bar that carries them: a
 *  provider's drawer used to be a shorter, different site (owner, 23 Dec 2026). */
export const SITE_DESTINATIONS = [
  { to: '/', key: 'nav.home' as const },
  { to: '/services', key: 'nav.services' as const },
  { to: '/offers', key: 'nav.offers' as const },
  { to: '/cafes', key: 'nav.cafes' as const },
  { to: '/housing', key: 'nav.housing' as const },
  { to: '/transport', key: 'nav.transport' as const },
  { to: '/study-spots', key: 'nav.studySpots' as const },
] as const;

const PUBLIC_LINKS = [
  { to: '/', key: 'nav.home' as const, icon: 'home' },
  { to: '/services', key: 'nav.services' as const, icon: 'list' },
  { to: '/offers', key: 'nav.offers' as const, icon: 'tag' },
  { to: '/cafes', key: 'nav.cafes' as const, icon: 'store' },
  { to: '/housing', key: 'nav.housing' as const, icon: 'house' },
] as const;

/** Everything else lives behind one quiet menu, so the bar stays three things wide. */
const MORE_LINKS = [
  { to: '/about', key: 'nav.about' as const, icon: 'info' },
  { to: '/faq', key: 'nav.faq' as const, icon: 'help' },
  { to: '/contact', key: 'nav.contact' as const, icon: 'mail' },
] as const;

/* One distinct icon per destination: two links sharing a heart or a house reads
   as a copy-paste slip, and the menu is nine rows of nothing but icons. */
const MENU_ICONS = {
  sparkle: SparkleIcon,
  home: HomeIcon,
  house: MapPinIcon,
  store: StoreIcon,
  list: ListIcon,
  tag: TagIcon,
  info: InfoIcon,
  help: FileIcon,
  mail: GlobeIcon,
};

export function PublicHeader() {
  const { t } = useLocale();
  const { state } = useAuth();
  const account = state.status === 'signedIn' ? state.me.user : null;
  /* Until the session answers, the bar says nothing: it used to print «تسجيل
     الدخول / إنشاء حساب» at a student who was signed in, for as long as the
     answer took (owner, 25 Dec 2026). */
  const authReady = state.status !== 'loading';
  const [open, setOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    setOpen(false);
  }, [location.key]);

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  return (
    <>
      <PreviewBar />
      <header className="sahl-header">
      <div className="sahl-header__inner container container--wide">
        <Logo />

        <nav className="sahl-header__nav" aria-label={t('nav.home')}>
          {PUBLIC_LINKS.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.to === '/'}
              className={({ isActive }) =>
                `sahl-header__link ${isActive ? 'is-active' : ''}`
              }
            >
              {t(link.key)}
            </NavLink>
          ))}
          <details className="sahl-more">
            <summary className="sahl-header__link sahl-more__summary">{t('nav.more')}</summary>
            <ul className="sahl-more__list">
              {MORE_LINKS.map((link) => (
                <li key={link.to}>
                  <NavLink to={link.to} className="sahl-more__link">
                    {t(link.key)}
                  </NavLink>
                </li>
              ))}
            </ul>
          </details>
        </nav>

        <div className="sahl-header__actions">
          {/* The switch belongs on every page, signed in or not (owner, 23 Dec 2026). */}
          <LanguageToggle compact />
          <form
            className={`sahl-search${searchOpen ? ' is-open' : ''}`}
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              const value = new FormData(event.currentTarget).get('q');
              const term = typeof value === 'string' ? value.trim() : '';
              if (term.length < 2) return;
              setSearchOpen(false);
              navigate(`/search?q=${encodeURIComponent(term)}`);
            }}
            noValidate
          >
            <label className="sahl-search__label" htmlFor="sahl-search-input">
              {t('nav.searchLabel')}
            </label>
            <input
              id="sahl-search-input"
              name="q"
              type="search"
              className="sahl-search__input"
              placeholder={t('nav.searchPlaceholder')}
              autoComplete="off"
              defaultValue={location.pathname === '/search' ? (new URLSearchParams(location.search).get('q') ?? '') : ''}
            />
            <button type="submit" className="sahl-search__go" aria-label={t('nav.searchGo')}>
              <SearchIcon size={18} />
            </button>
          </form>
          <button
            type="button"
            className="sahl-searchtoggle"
            aria-label={t('nav.searchLabel')}
            aria-expanded={searchOpen}
            onClick={() => setSearchOpen((value) => !value)}
          >
            <SearchIcon size={20} />
          </button>
          {!authReady ? (
            <span className="sahl-header__authwait" aria-hidden="true" />
          ) : account ? (
            <Button size="sm" to={ROLE_HOME_PATH[account.role]}>
              {t('dash.account')}
            </Button>
          ) : (
            <>
              <Button variant="ghost" size="sm" to="/login">
                {t('nav.login')}
              </Button>
              <Button size="sm" to="/register">
                {t('nav.register')}
              </Button>
            </>
          )}
          <IconButton
            label={open ? t('nav.closeMenu') : t('nav.openMenu')}
            className="sahl-header__burger"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls="sahl-mobile-menu"
          >
            {open ? <CloseIcon /> : <MenuIcon />}
          </IconButton>
        </div>
      </div>

      </header>

      {/* The menu is a sibling of the header, not a child: the header is sticky
          with its own z-index and a backdrop-filter, so a fixed panel inside it
          is trapped in the header's stacking context and the page covers it. */}
      {open && (
        <div className="sahl-mobile-menu" id="sahl-mobile-menu">
          <nav aria-label={t('nav.openMenu')}>
            {[...PUBLIC_LINKS, ...MORE_LINKS].map((link) => {
              const Icon = MENU_ICONS[link.icon];
              return (
                <NavLink key={link.to} to={link.to} className="sahl-mobile-menu__link">
                  <span className="sahl-mobile-menu__icon" aria-hidden="true">
                    <Icon size={20} />
                  </span>
                  {t(link.key)}
                </NavLink>
              );
            })}
          </nav>
          <div className="sahl-mobile-menu__actions">
            {!authReady ? (
              <span className="sahl-header__authwait" aria-hidden="true" />
            ) : account ? (
              <Button block to={ROLE_HOME_PATH[account.role]}>
                {t('dash.account')}
              </Button>
            ) : (
              <>
                <Button variant="secondary" block to="/login">
                  {t('nav.login')}
                </Button>
                <Button block to="/register">
                  {t('nav.register')}
                </Button>
              </>
            )}
          </div>
        </div>
      )}

    </>
  );
}

/* ------------------------------------------------------------------ */
/* Public footer                                                       */
/* ------------------------------------------------------------------ */

export function PublicFooter() {
  const { t, pick } = useLocale();
  return (
    <footer className="sahl-footer">
      <div className="container container--wide sahl-footer__grid">
        <div className="sahl-footer__brand">
          <Logo />
          <p>{t('footer.about')}</p>
          <Badge tone="neutral" dot>
            {t('brand.city')}
          </Badge>
        </div>

        <div>
          <h3 className="sahl-footer__title">{t('footer.services')}</h3>
          <ul className="sahl-footer__list">
            {SERVICE_CATALOGUE.map((service) => (
              <li key={service.key}>
                <Link to={service.path}>{pick(service.label)}</Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="sahl-footer__title">{t('footer.platform')}</h3>
          <ul className="sahl-footer__list">
            <li>
              <Link to="/about">{t('nav.about')}</Link>
            </li>
            <li>
              <Link to="/faq">{t('nav.faq')}</Link>
            </li>
            <li>
              <Link to="/contact">{t('nav.contact')}</Link>
            </li>
            <li>
              <Link to="/join">{t('join.providerCta')}</Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="sahl-footer__title">{t('footer.legal')}</h3>
          <ul className="sahl-footer__list">
            <li>
              <Link to="/privacy">{t('footer.privacy')}</Link>
            </li>
            <li><Link to="/terms">{t('footer.terms')}</Link></li>
            <li><Link to="/transport-policy">{pick({ar:'سياسة المواصلات',en:'Transport policy'})}</Link></li>
            <li><Link to="/payment-policy">{pick({ar:'سياسة الدفع',en:'Payment policy'})}</Link></li>
            <li><Link to="/refunds">{pick({ar:'سياسة الاسترداد والإلغاء',en:'Refund and cancellation'})}</Link></li>
          </ul>
        </div>
      </div>

      <div className="container container--wide sahl-footer__bottom">
        <span>
          © {new Date().getFullYear()} {t('brand.name')} — {t('footer.rights')}
        </span>
        <span className="sahl-footer__built">{t('footer.built')}</span>
      </div>
    </footer>
  );
}

/* ------------------------------------------------------------------ */
/* Public shell                                                        */
/* ------------------------------------------------------------------ */

export function PublicShell({ children }: { children: ReactNode }) {
  const { t } = useLocale();
  const root = useSceneMotion<HTMLDivElement>();
  return (
    <div className="sahl-page" ref={root}>
      <a className="skip-link" href="#main">
        {t('nav.skipToContent')}
      </a>
      <PublicHeader />
      <main id="main">{children}</main>
      <PublicFooter />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Dashboard shell                                                     */
/* ------------------------------------------------------------------ */

type NavIconRenderer = (props: { size?: number }) => ReactNode;

const NAV_ICONS: Record<string, NavIconRenderer> = {
  chart: (props) => <ChartIcon {...props} />,
  user: (props) => <UserIcon {...props} />,
  shield: (props) => <ShieldIcon {...props} />,
  bell: (props) => <BellIcon {...props} />,
  settings: (props) => <SettingsIcon {...props} />,
  bus: (props) => <BusIcon {...props} />,
  home: (props) => <HomeIcon {...props} />,
  book: (props) => <BookIcon {...props} />,
  tag: (props) => <TagIcon {...props} />,
  heart: (props) => <HeartIcon {...props} />,
  check: (props) => <CheckIcon {...props} />,
  alert: (props) => <AlertIcon {...props} />,
  list: (props) => <ListIcon {...props} />,
  plus: (props) => <PlusIcon {...props} />,
  users: (props) => <UsersIcon {...props} />,
  clock: (props) => <ClockIcon {...props} />,
  store: (props) => <StoreIcon {...props} />,
  file: (props) => <FileIcon {...props} />,
};

/** Base path per role, so a sidebar link always lands on its own dashboard. */
const DASH_BASE: Record<Role, string> = {
  STUDENT: '/dashboard/student',
  DRIVER: '/dashboard/driver',
  PROPERTY_OWNER: '/dashboard/property',
  RESTAURANT_OWNER: '/dashboard/restaurant',
  ADMIN: '/dashboard/admin',
};

/* A student's ledger sections are real pages, not anchors on one long
   board: the sidebar used to scroll to a section that already had a page
   of its own (review, 25 Dec 2026). */
const PAGE_SECTIONS: Partial<Record<string, Set<string>>> = {
  STUDENT: new Set(['bookings', 'orders']),
};

export function DashboardShell({
  role,
  activeKey,
  title,
  subtitle,
  actions,
  children,
}: {
  role: Role;
  activeKey: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { t, pick, locale } = useLocale();
  const { state, signOut } = useAuth();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);
  /* The drawer is a panel, so the page behind it holds still and Esc closes it
     (owner, 23 Dec 2026). */
  useEffect(() => {
    document.body.style.overflow = drawerOpen ? 'hidden' : '';
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [drawerOpen]);
  const [confirmOut, setConfirmOut] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const groups = DASHBOARD_NAV[role];
  const account = state.status === 'signedIn' ? state.me.user : null;

  return (
    <div className="sahl-dash">
      <PreviewBar />
      <aside
        id="sahl-dash-drawer"
        className={`sahl-dash__sidebar ${drawerOpen ? 'is-open' : ''}`}
        role="dialog"
        aria-modal={drawerOpen ? 'true' : undefined}
        aria-label={t('nav.openMenu')}
      >
        <div className="sahl-dash__sidebar-head">
          <Logo size="sm" />
          <IconButton
            label={t('nav.closeMenu')}
            className="sahl-dash__close"
            onClick={() => setDrawerOpen(false)}
          >
            <CloseIcon />
          </IconButton>
        </div>

        <div className="sahl-dash__role">
          <span className="sahl-dash__role-name">{ROLE_LABELS[role][locale]}</span>
          <Badge tone="neutral" dot>
            {t(DASHBOARD_TITLE_KEY[role])}
          </Badge>
        </div>

        {/* The desk used to be a room with no door to the site: the only way back
            was a small link at the bottom. These are the same destinations as the
            public header, so an admin can look at what they are changing. */}
        <nav className="sahl-dash__site" aria-label={t('nav.home')}>
          {PUBLIC_LINKS.map((link) => (
            <Link key={link.to} to={link.to} className="sahl-dash__site-link">
              {t(link.key)}
            </Link>
          ))}
        </nav>

        <nav className="sahl-dash__nav" aria-label={t(DASHBOARD_TITLE_KEY[role])}>
          {groups.map((group) => (
            <div key={group.title.en} className="sahl-dash__group">
              <p className="sahl-dash__group-title">{pick(group.title)}</p>
              <ul>
                {group.items.map((item) => {
                  const Icon: NavIconRenderer = NAV_ICONS[item.icon] ?? NAV_ICONS.list!;
                  const isActive = item.key === activeKey;
                  return (
                    <li key={item.key}>
                      <Link
                        /* The desk gets a page per section, so a long board
                           becomes twelve short ones (owner, 22 Dec 2026). The
                           other roles still share one page with anchors. */
                        to={role === 'ADMIN' || PAGE_SECTIONS[role]?.has(item.key) ? `${DASH_BASE[role]}/${item.key}` : `${DASH_BASE[role]}#${item.key}`}
                        className={`sahl-dash__link ${isActive ? 'is-active' : ''}`}
                        aria-current={isActive ? 'page' : undefined}
                      >
                        <span className="sahl-dash__link-icon">
                          <Icon size={18} />
                        </span>
                        <span>{pick(item.label)}</span>
                        {item.needsVerification && (
                          <span className="sahl-dash__gate" title={t('dash.verifiedGate')}>
                            <ShieldIcon size={14} />
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="sahl-dash__sidebar-foot">
          <Link to="/" className="sahl-dash__foot-link">
            {t('dash.backToSite')}
          </Link>
          <button type="button" className="sahl-dash__foot-link" onClick={() => setConfirmOut(true)}>
            <LogoutIcon size={16} />
            {t('dash.signOut')}
          </button>
        </div>
      </aside>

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

      {drawerOpen && (
        <button
          type="button"
          className="sahl-dash__scrim"
          aria-label={t('nav.closeMenu')}
          onClick={() => setDrawerOpen(false)}
        />
      )}

      <div className="sahl-dash__main">
        <header className="sahl-dash__topbar">
          <div className="sahl-dash__topbar-start">
            <IconButton
              label={drawerOpen ? t('nav.closeMenu') : t('nav.openMenu')}
              className="sahl-dash__burger"
              onClick={() => setDrawerOpen((value) => !value)}
              aria-expanded={drawerOpen}
              aria-controls="sahl-dash-drawer"
            >
              <MenuIcon />
            </IconButton>
            {/* The mark rides in the bar for every role; on the desk it is a
                phone-only presence, since the desk's head already carries the
                name (owner, 23 Dec 2026). */}
            <span className={`sahl-dash__mark${role === 'ADMIN' ? ' sahl-dash__mark--admin' : ''}`}>
              <Logo size="sm" />
            </span>
            <div>
              <h1 className="sahl-dash__title">{title}</h1>
              {subtitle && <p className="sahl-dash__subtitle">{subtitle}</p>}
            </div>
            {role !== 'ADMIN' && (
              <nav className="sahl-dash__sitebar" aria-label={t('nav.home')}>
                {STUDENT_BAR_LINKS.map((link) => (
                  <Link key={link.to} to={link.to} className="sahl-dash__sitebar-link">
                    {t(link.key)}
                  </Link>
                ))}
              </nav>
            )}
          </div>
          <div className="sahl-dash__topbar-end">
            {/* No role picker: the desk works, it does not try on roles
                (owner, 22 Dec 2026). */}
            <LanguageToggle compact />
            <NotificationBell />
            <span className="sahl-dash__account">
              <UserIcon size={16} />
              {account ? account.fullName : ''}
            </span>
            <Link to="/assistant" className="sahl-dash__search" aria-label={t('nav.search')}>
              <SearchIcon size={18} />
            </Link>
          </div>
        </header>

        {actions && <div className="sahl-dash__actions">{actions}</div>}
        <div className="sahl-dash__content">{children}</div>
      </div>
    </div>
  );
}

export function DashboardStatGrid({ items }: { items: Array<{ label: string; hint?: string }> }) {
  return (
    <div className="sahl-stat-grid">
      {items.map((item) => (
        <div key={item.label} className="sahl-stat">
          <p className="sahl-stat__label">{item.label}</p>
          <p className="sahl-stat__value" aria-label="no data">
            —
          </p>
          {item.hint && <p className="sahl-stat__hint">{item.hint}</p>}
        </div>
      ))}
    </div>
  );
}

export function DashboardSection({
  title,
  description,
  children,
  actions,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="sahl-dash-section">
      <div className="sahl-dash-section__head">
        <div>
          <h2 className="sahl-dash-section__title">{title}</h2>
          {description && <p className="sahl-dash-section__description">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}
