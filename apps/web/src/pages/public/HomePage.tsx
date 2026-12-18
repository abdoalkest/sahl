import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  SERVICE_CATALOGUE,
  SERVICE_BY_KEY,
  formatMoney,
  type OfferCard,
  type PropertyCard,
  type ServiceKey,
  type StudySpotCard,
  type TripCard,
} from '@sahl/shared';
import { useLocale } from '../../i18n/LocaleContext';
import {
  SERVICE_ICONS,
  ArrowForwardIcon,
  CheckIcon,
  ChevronDownIcon,
  SearchIcon,
  SparkleIcon,
} from '../../components/icons';
import { Button } from '../../components/ui/primitives';
import { ErrorState, LoadingState } from '../../components/ui/patterns';
import { usePublicHome } from './usePublicHome';

type Copy = readonly [string, string];

/** The four services, in the order a student actually needs them. */
const ORDER: Array<{ key: ServiceKey; numeral: string; line: Copy }> = [
  { key: 'housing', numeral: '01', line: ['سكن قريب من الجامعة', 'A room near campus'] },
  { key: 'transport', numeral: '02', line: ['مقعد في رحلة', 'A seat on a ride'] },
  { key: 'study-spots', numeral: '03', line: ['مكان تذاكر فيه', 'A place to study'] },
  { key: 'offers', numeral: '04', line: ['أكل وخصومات', 'Food and student deals'] },
];

/**
 * The map drifts against the type as the page moves. Motion is only switched on
 * when the reader allows it; the page is complete and still without it.
 */
function useDrift() {
  const root = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      node.dataset.motion = 'reduced';
      return;
    }
    node.dataset.motion = 'full';
    const drift = () => {
      const y = Math.min(window.scrollY, 900);
      node.style.setProperty('--drift', `${y * -0.06}px`);
    };
    drift();
    window.addEventListener('scroll', drift, { passive: true });
    return () => window.removeEventListener('scroll', drift);
  }, []);
  return root;
}

export function HomePage() {
  const { t, pick, locale } = useLocale();
  const { state, reload } = usePublicHome();
  const navigate = useNavigate();
  const root = useDrift();
  const [scope, setScope] = useState<ServiceKey>('housing');
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);

  const tx = (value: Copy) => value[locale === 'ar' ? 0 : 1];
  const collections = state.status === 'ready' ? state.data.collections : null;
  const loading = state.status === 'loading';
  const error = state.status === 'error' ? state.error : null;
  const notConfigured = error?.code === 'DATABASE_NOT_CONFIGURED';

  const counts = useMemo(
    () => ({
      housing: collections?.properties.length ?? 0,
      transport: collections?.trips.length ?? 0,
      'study-spots': collections?.studySpots.length ?? 0,
      offers: collections?.offers.length ?? 0,
    }),
    [collections],
  );

  function submitSearch(event: React.FormEvent) {
    event.preventDefault();
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    const path = SERVICE_BY_KEY[scope].path;
    navigate(params.toString() ? `${path}?${params.toString()}` : path);
  }

  const housing = collections?.properties.slice(0, 3) ?? [];
  const rides = collections?.trips.slice(0, 3) ?? [];
  const spots = collections?.studySpots.slice(0, 3) ?? [];
  const offers = collections?.offers.slice(0, 3) ?? [];
  const hasRows = housing.length + rides.length + spots.length + offers.length > 0;

  return (
    <div className="v3" ref={root}>
      {/* --------------------------- Masthead scene --------------------------- */}
      <section className="v3-masthead">
        <div className="v3-map" aria-hidden="true">
          <CampusLayer />
        </div>
        <div className="container container--wide v3-masthead__inner">
          <div className="v3-masthead__meta">
            <span className="v3-kicker">
              <span className="v3-kicker__dot" />
              {t('brand.city')}
            </span>
            <span className="v3-masthead__count">
              {tx(['أربع خدمات · منصة واحدة', 'Four services · one platform'])}
            </span>
          </div>

          <h1 className="v3-title">
            {locale === 'ar' ? (
              <>
                حياتك الجامعية
                <br />
                <em>أسهل</em>
                <span className="v3-title__stop" aria-hidden="true">.</span>
              </>
            ) : (
              <>
                Student life,
                <br />
                <em>made easier</em>
                <span className="v3-title__stop" aria-hidden="true">.</span>
              </>
            )}
          </h1>

          <p className="v3-lede">{t('hero.subtitle')}</p>

          {/* Search is a tool for someone who already knows what they want, so it
              lives at the end of the index rather than in the middle of the scene. */}
          <div className="v3-index" id="services">
            <div className="v3-index__head">
              <span>{tx(['اختار الخدمة', 'Choose a service'])}</span>
              <div className={`v3-find ${searchOpen ? 'is-open' : ''}`}>
                <button
                  type="button"
                  className="v3-find__toggle"
                  aria-expanded={searchOpen}
                  onClick={() => setSearchOpen((open) => !open)}
                >
                  <SearchIcon size={16} />
                  {tx(['بحث سريع', 'Quick search'])}
                </button>
                {searchOpen && (
                  <form className="v3-find__form" onSubmit={submitSearch} role="search">
                    <label className="v3-find__scope">
                      <span className="sr-only">{t('hero.searchScope')}</span>
                      <select value={scope} onChange={(event) => setScope(event.target.value as ServiceKey)}>
                        {SERVICE_CATALOGUE.map((service) => (
                          <option key={service.key} value={service.key}>
                            {pick(service.label)}
                          </option>
                        ))}
                      </select>
                      <ChevronDownIcon size={13} />
                    </label>
                    <input
                      id="hero-search"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder={t('hero.searchPlaceholder')}
                      autoComplete="off"
                      aria-label={t('hero.searchLabel')}
                    />
                    <button type="submit" aria-label={t('hero.searchButton')}>
                      <ArrowForwardIcon size={16} />
                    </button>
                  </form>
                )}
              </div>
            </div>

            <ul className="v3-index__list">
              {ORDER.map((row) => {
                const service = SERVICE_BY_KEY[row.key];
                const Icon = SERVICE_ICONS[service.icon];
                return (
                  <li key={row.key}>
                    <Link to={service.path} className="v3-index__row">
                      <span className="v3-index__numeral">{row.numeral}</span>
                      <span className="v3-index__icon">
                        <Icon size={18} />
                      </span>
                      <span className="v3-index__label">{pick(service.label)}</span>
                      <span className="v3-index__line">{tx(row.line)}</span>
                      <span className="v3-index__count">
                        {collections ? counts[row.key] : '—'}
                      </span>
                      <ArrowForwardIcon size={18} />
                    </Link>
                  </li>
                );
              })}
            </ul>
            <p className="v3-index__note">
              <CheckIcon size={15} />
              {t('hero.note')}
            </p>
          </div>
        </div>
      </section>

      {/* ---------------------------- Services grid --------------------------- */}
      <section className="v3-panels" data-reveal>
        <div className="container container--wide">
          <header className="v3-panels__head">
            <h2>{t('services.title')}</h2>
            <p>{t('services.subtitle')}</p>
          </header>
          <div className="v3-panels__grid">
            {ORDER.map((row, index) => {
              const service = SERVICE_BY_KEY[row.key];
              const Icon = SERVICE_ICONS[service.icon];
              return (
                <Link
                  key={row.key}
                  to={service.path}
                  className={`v3-panel ${index === 0 ? 'v3-panel--lead' : ''}`}
                >
                  <span className="v3-panel__numeral">{row.numeral}</span>
                  <span className="v3-panel__icon">
                    <Icon size={index === 0 ? 26 : 20} />
                  </span>
                  <h3>{pick(service.label)}</h3>
                  <p>{pick(service.description)}</p>
                  <span className="v3-panel__foot">
                    {collections ? (
                      <span className="v3-panel__count">
                        {counts[row.key]} {tx(['معروض الآن', 'live now'])}
                      </span>
                    ) : (
                      <span className="v3-panel__count">{tx(['قيد التحميل', 'Loading'])}</span>
                    )}
                    <span className="v3-panel__go">
                      {t('services.open')}
                      <ArrowForwardIcon size={16} />
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* ------------------------------- Ledger ------------------------------- */}
      <section className="v3-ledger" data-reveal>
        <div className="container container--wide">
          <header className="v3-ledger__head">
            <h2>{t('explore.title')}</h2>
            <p>{t('explore.subtitle')}</p>
          </header>

          {loading && <LoadingState label={t('state.loading')} lines={3} />}
          {error && (
            <ErrorState
              title={notConfigured ? t('state.notConfiguredTitle') : t('state.errorTitle')}
              body={notConfigured ? t('state.notConfiguredBody') : t('state.errorBody')}
              retryLabel={t('state.retry')}
              onRetry={reload}
            />
          )}
          {collections && !hasRows && (
            <div className="v3-ledger__none">
              <p>{t('state.emptyDefault')}</p>
              <p className="v3-ledger__none-sub">{t('explore.empty.housing')}</p>
              <Link to="/housing" className="v3-ledger__none-link">
                {t('services.open')}
                <ArrowForwardIcon size={15} />
              </Link>
            </div>
          )}

          {collections && hasRows && (
            <div className="v3-ledger__columns">
              <Ledger
                title={t('explore.tab.housing')}
                href="/housing"
                rows={housing.map((item) => ({
                  id: item.id,
                  href: `/housing/${item.id}`,
                  title: item.title,
                  meta: [item.area, `${item.rooms} ${t('units.rooms')}`].filter(Boolean).join(' · '),
                  value: formatMoney(item.monthlyRent, locale),
                  suffix: t('units.perMonth'),
                }))}
              />
              <Ledger
                title={t('explore.tab.transport')}
                href="/transport"
                rows={rides.map((item) => ({
                  id: item.id,
                  href: `/transport/${item.id}`,
                  title: `${item.originLabel} → ${item.destinationLabel}`,
                  meta: new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                    timeZone: 'Africa/Cairo',
                  }).format(new Date(item.departAt)),
                  value: formatMoney(item.seatPrice, locale),
                  suffix: t('units.perSeat'),
                }))}
              />
              <Ledger
                title={t('explore.tab.study')}
                href="/study-spots"
                rows={spots.map((item) => ({
                  id: item.id,
                  href: `/study-spots/${item.id}`,
                  title: item.name,
                  meta: item.area ?? '',
                  value: item.priceFrom ? formatMoney(item.priceFrom, locale) : '—',
                  suffix: item.priceFrom ? t('units.from') : '',
                }))}
              />
              <Ledger
                title={t('offers.eyebrow')}
                href="/offers"
                rows={offers.map((item) => ({
                  id: item.id,
                  href: `/offers/${item.id}`,
                  title: item.title,
                  meta: item.providerName,
                  value: item.price ? formatMoney(item.price, locale) : item.discountLabel ?? '—',
                  suffix: '',
                }))}
              />
            </div>
          )}
        </div>
      </section>

      {/* ------------------------------ Method -------------------------------- */}
      <section className="v3-method" data-reveal>
        <div className="container container--wide">
          <header className="v3-method__head">
            <h2>{t('how.title')}</h2>
            <span className="v3-kicker v3-kicker--light">{t('how.eyebrow')}</span>
          </header>
          <ol className="v3-method__steps">
            {([1, 2, 3] as const).map((step) => (
              <li key={step}>
                <span className="v3-method__numeral">{`0${step}`}</span>
                <h3>{t(`how.step${step}.title` as const)}</h3>
                <p>{t(`how.step${step}.body` as const)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* -------------------------------- AI ---------------------------------- */}
      <section className="v3-ai" data-reveal>
        <div className="container container--wide v3-ai__inner">
          <div className="v3-ai__lead">
            <span className="v3-kicker">{t('ai.eyebrow')}</span>
            <h2>{t('ai.title')}</h2>
            <p className="v3-ai__quote">
              {locale === 'ar' ? '«شقة بغرفتين في حدود ٤٠٠٠ جنيه»' : '“a two-room flat within EGP 4,000”'}
            </p>
            <Button variant="accent" to="/ai" trailing={<SparkleIcon size={16} />}>
              {t('ai.cta')}
            </Button>
          </div>
          <div className="v3-ai__rules">
            <p className="v3-ai__body">{t('ai.body')}</p>
            <ul>
              {(['ai.rule1', 'ai.rule2', 'ai.rule3'] as const).map((rule) => (
                <li key={rule}>
                  <CheckIcon size={16} />
                  {t(rule)}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* -------------------------------- Join -------------------------------- */}
      <section className="v3-join" data-reveal>
        <div className="container container--wide v3-join__inner">
          <div className="v3-join__lead">
            <h2>{t('join.title')}</h2>
            <p>{t('join.body')}</p>
          </div>
          <div className="v3-join__paths">
            <article>
              <span className="v3-kicker v3-kicker--light">{t('join.studentCta')}</span>
              <h3>{t('dash.title.student')}</h3>
              <p>{t('hero.note')}</p>
              <div className="v3-join__actions">
                <Button to="/register" trailing={<ArrowForwardIcon size={16} />}>
                  {t('nav.register')}
                </Button>
                <Button variant="ghost" to="/login">
                  {t('nav.login')}
                </Button>
              </div>
            </article>
            <article>
              <span className="v3-kicker v3-kicker--light">{t('join.providerCta')}</span>
              <h3>{t('offers.emptyCta')}</h3>
              <p>{t('dash.verifiedGate')}</p>
              <div className="v3-join__actions">
                <Button variant="accent" to="/join" trailing={<ArrowForwardIcon size={16} />}>
                  {t('join.providerCta')}
                </Button>
              </div>
            </article>
          </div>
        </div>
      </section>
    </div>
  );
}

type LedgerRow = { id: string; href: string; title: string; meta: string; value: string; suffix: string };

function Ledger({ title, href, rows }: { title: string; href: string; rows: LedgerRow[] }) {
  const { locale } = useLocale();
  return (
    <section className="v3-ledger__column">
      <header>
        <h3>{title}</h3>
        <Link to={href} className="v3-ledger__all">
          {locale === 'ar' ? 'الكل' : 'All'}
          <ArrowForwardIcon size={14} />
        </Link>
      </header>
      {rows.length === 0 ? (
        <p className="v3-ledger__empty">{locale === 'ar' ? 'مفيش حاجة منشورة هنا لسه' : 'Nothing published here yet'}</p>
      ) : (
        <ul>
          {rows.map((row) => (
            <li key={row.id}>
              <Link to={row.href}>
                <span className="v3-ledger__title">{row.title}</span>
                <span className="v3-ledger__meta">{row.meta}</span>
                <span className="v3-ledger__value">
                  {row.value}
                  {row.suffix && <em>{row.suffix}</em>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The campus drawn as a layer, not as a card: it sits under the type and drifts. */
function CampusLayer() {
  const { locale } = useLocale();
  return (
    <svg viewBox="0 0 1200 760" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="v3fade" x2="0" y2="1" gradientUnits="objectBoundingBox">
          <stop stopColor="#F4FAF6" />
          <stop offset="1" stopColor="#E3F1E8" />
        </linearGradient>
      </defs>
      <rect width="1200" height="760" fill="url(#v3fade)" />
      <g stroke="#BCD9C9" strokeWidth="9" strokeLinejoin="round">
        <path d="M-20 200 260 60 420 120 470 -20M-30 470l420-160 300-140 560 120M90 780l210-140 220-40 350-230 280-100M-20 620l300-100 180-40 350-190 240-110" />
        <path d="M140-20l140 240 60 100-12 46-64 176 116 320M420-40l100 300 44 120 104 136 72 214-16 126M700-20l66 256 216 348" />
      </g>
      <g stroke="#FFFFFF" strokeWidth="4" strokeLinejoin="round">
        <path d="M-20 200 260 60 420 120 470 -20M-30 470l420-160 300-140 560 120M90 780l210-140 220-40 350-230 280-100M-20 620l300-100 180-40 350-190 240-110" />
        <path d="M140-20l140 240 60 100-12 46-64 176 116 320M420-40l100 300 44 120 104 136 72 214-16 126M700-20l66 256 216 348" />
      </g>
      <path d="M120 360c140-60 220-50 300-20 100 38 180 30 240-34 76-80 160-110 350-76" stroke="#0E7357" strokeOpacity=".35" strokeWidth="2.5" strokeDasharray="5 9" />
      <path d="M210 600c44 108 164 142 310 92 176-60 344-172 448-100" stroke="#E37824" strokeOpacity=".45" strokeWidth="2.5" strokeDasharray="4 9" />
      <circle cx="760" cy="330" r="150" fill="#0E7357" opacity=".06" />
      <circle cx="760" cy="330" r="118" stroke="#0E7357" strokeOpacity=".14" />
      <text
        x="760"
        y="560"
        textAnchor="middle"
        fill="#0E7357"
        fillOpacity=".5"
        fontSize="15"
        fontWeight="600"
        letterSpacing="2"
      >
        {locale === 'ar' ? 'جامعة طنطا' : 'TANTA UNIVERSITY'}
      </text>
    </svg>
  );
}
