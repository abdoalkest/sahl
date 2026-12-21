import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ROLE_LABELS, SERVICE_CATALOGUE, type Role } from '@sahl/shared';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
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
        <span className="sahl-logo__tag">{locale === 'ar' ? 'SAHL' : 'سهل'}</span>
      </span>
    </Link>
  );
}

/* ------------------------------------------------------------------ */
/* Language toggle                                                     */
/* ------------------------------------------------------------------ */

export function LanguageToggle({ compact = false }: { compact?: boolean }) {
  const { t, toggleLocale } = useLocale();
  return (
    <button
      type="button"
      className={`sahl-lang ${compact ? 'sahl-lang--compact' : ''}`}
      onClick={toggleLocale}
      aria-label={t('nav.languageSwitchLabel')}
    >
      <GlobeIcon size={18} />
      <span>{t('nav.languageSwitch')}</span>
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

const PUBLIC_LINKS = [
  { to: '/', key: 'nav.home' as const, icon: 'home' },
  { to: '/services', key: 'nav.services' as const, icon: 'list' },
  { to: '/offers', key: 'nav.offers' as const, icon: 'tag' },
  { to: '/cafes', key: 'nav.cafes' as const, icon: 'store' },
  { to: '/housing', key: 'nav.housing' as const, icon: 'house' },
] as const;

/** Everything else lives behind one quiet menu, so the bar stays three things wide. */
const MORE_LINKS = [
  { to: '/assistant', key: 'nav.assistant' as const, icon: 'sparkle' },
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
          {account ? (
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
            {account ? (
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
          </ul>
        </div>
      </div>

      <div className="container container--wide sahl-footer__bottom">
        <span>
          © {new Date().getFullYear()} {t('brand.name')} — {t('footer.rights')}
        </span>
        <span className="sahl-footer__built">{t('footer.built')}</span>
        <span className="sahl-footer__demo">{t('footer.demo')}</span>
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
  const groups = DASHBOARD_NAV[role];
  const account = state.status === 'signedIn' ? state.me.user : null;

  return (
    <div className="sahl-dash">
      <PreviewBar />
      <aside className={`sahl-dash__sidebar ${drawerOpen ? 'is-open' : ''}`}>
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
                        to={`${DASH_BASE[role]}#${item.key}`}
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
          <button
            type="button"
            className="sahl-dash__foot-link"
            onClick={async () => {
              await signOut();
              navigate('/');
            }}
          >
            <LogoutIcon size={16} />
            {t('dash.signOut')}
          </button>
        </div>
      </aside>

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
              label={t('nav.openMenu')}
              className="sahl-dash__burger"
              onClick={() => setDrawerOpen(true)}
            >
              <MenuIcon />
            </IconButton>
            <div>
              <h1 className="sahl-dash__title">{title}</h1>
              {subtitle && <p className="sahl-dash__subtitle">{subtitle}</p>}
            </div>
          </div>
          <div className="sahl-dash__topbar-end">
            {account?.role === 'ADMIN' && !(state.status === 'signedIn' && state.me.preview) && (
              <label className="sahl-dash__previewas">
                <span>{pick({ ar: 'معاينة كـ', en: 'Preview as' })}</span>
                <select
                  defaultValue=""
                  onChange={async (event) => {
                    const wanted = event.target.value;
                    if (!wanted) return;
                    event.target.value = '';
                    await catalogRequest('/admin/preview/start', {
                      method: 'POST',
                      headers: { 'content-type': 'application/json' },
                      body: JSON.stringify({ role: wanted }),
                    });
                    window.location.href = ROLE_HOME_PATH[wanted as Role];
                  }}
                >
                  <option value="">{pick({ ar: 'اختار', en: 'Choose' })}</option>
                  <option value="STUDENT">{ROLE_LABELS.STUDENT[locale]}</option>
                  <option value="PROPERTY_OWNER">{ROLE_LABELS.PROPERTY_OWNER[locale]}</option>
                  <option value="DRIVER">{ROLE_LABELS.DRIVER[locale]}</option>
                  <option value="RESTAURANT_OWNER">{ROLE_LABELS.RESTAURANT_OWNER[locale]}</option>
                </select>
              </label>
            )}
            <LanguageToggle compact />
            <IconButton label={t('dash.notifications')}>
              <BellIcon />
            </IconButton>
            <span className="sahl-dash__account">
              <UserIcon size={16} />
              {account ? account.fullName : ''}
            </span>
            <span className="sahl-dash__search">
              <SearchIcon size={18} />
            </span>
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
