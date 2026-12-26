import { useEffect, useState } from 'react';
import { SafeImage } from '../../components/ui/SafeImage';
import { Link, useNavigate } from 'react-router-dom';
import { formatMoney } from '../../lib/format';
import { usePublicHome } from './usePublicHome';
import { useLocale } from '../../i18n/LocaleContext';
import { BookIcon, BusIcon, FileIcon, HomeIcon, InfoIcon, ListIcon, TagIcon, UsersIcon } from '../../components/icons';
import { useSceneMotion } from './variants/motion';
import { LanguageToggle, Logo } from '../../components/layout/Shell';
import { useAuth } from '../../auth/AuthContext';
import { ROLE_HOME_PATH } from '@sahl/shared';
import { PreviewBar } from '../../components/layout/Shell';
import { countLabel } from '../../lib/plural';
import { placeLabel } from '../../lib/places';
import { imageProps } from '../../lib/image';
import { localized } from '../../lib/localize';
import '../../styles/v6.css';

const IMG = {
  light: '/img/home/arch-calm-1280.webp',
  room: '/img/home/room-calm-1280.webp',
  road: '/img/home/road-calm-1280.webp',
  food: '/img/home/food-calm-1280.webp',
  desk: '/img/home/desk-calm-1280.webp',
};

const CARD_WIDTHS = [640, 1280] as const;

function Check() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M4 10.5 8 14.5 16 5.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The student home, on the catalogue composition: full-bleed hero with a text
 * column, a credential strip, card rails four across, format cards, a figures
 * band, a call-to-action band and a four-column footer.
 */
export function HomeV6() {
  const root = useSceneMotion<HTMLDivElement>();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const { state: authState } = useAuth();
  const account = authState.status === 'signedIn' ? authState.me.user : null;

  /* The menu is a panel over the page, so the page behind it must not scroll. */
  useEffect(() => {
    if (!menuOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [menuOpen]);
  const [searchOpen, setSearchOpen] = useState(false);
  const { state } = usePublicHome();
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);

  const collections = state.status === 'ready' ? state.data.collections : null;
  /* The live totals the API counted, not the length of the six-card lists the
     page was handed: the hero is telling people how big the catalogue is. */
  const totals = state.status === 'ready' ? state.data.counts : null;
  /* null means "not counted yet", which is not the same as zero: the band used
     to open on 0 / 0 / 0 / 0 and fill in six seconds later, so anyone on a
     middling connection, or anyone taking a screenshot, saw an empty platform
     (review, 23 Dec 2026). A null prints a dash and never a number. */
  const counts: { housing: number | null; rides: number | null; offers: number | null; study: number | null } = {
    housing: totals?.properties ?? null,
    rides: totals?.trips ?? null,
    offers: totals?.offers ?? null,
    study: totals?.studySpots ?? null,
  };
  const DASH = '—';

  const bestOffer = collections?.offers[0] ?? null;

  const services = [
    {
      key: 'housing',
      href: '/housing',
      image: IMG.room,
      alt: L('أوضة فاضية بنور النهار', 'An empty room in daylight'),
      type: L('سكن', 'Housing'),
      title: L('أوضة أو شقة قريبة من الجامعة', 'A room or flat near campus'),
      provider: L('من أصحاب عقارات موثّقين', 'from verified owners'),
      meta: counts.housing === null ? DASH : counts.housing > 0 ? `${counts.housing} ${countLabel(counts.housing, { ar: { one: 'وحدة منشورة', two: 'وحدتين منشورتين', few: 'وحدات منشورة', many: 'وحدة منشورة' }, en: { one: 'published', many: 'published' } }, locale)}` : L('لسه مفيش منشور', 'nothing published yet'),
      price: collections?.properties[0]?.monthlyRent ?? null,
      unit: L('في الشهر', 'per month'),
      live: counts.housing !== null && counts.housing > 0,
    },
    {
      key: 'rides',
      href: '/transport',
      image: IMG.road,
      alt: L('طريق فاضي في نور النهار', 'An empty road in daylight'),
      type: L('رحلات', 'Rides'),
      title: L('مقعد في رحلة بين طنطا والجامعة', 'A seat between Tanta and the university'),
      provider: L('من سواقين موثّقين', 'from verified drivers'),
      meta: counts.rides === null ? DASH : counts.rides > 0 ? `${counts.rides} ${countLabel(counts.rides, { ar: { one: 'رحلة منشورة', two: 'رحلتين منشورتين', few: 'رحلات منشورة', many: 'رحلة منشورة' }, en: { one: 'published', many: 'published' } }, locale)}` : L('لسه مفيش منشور', 'nothing published yet'),
      price: collections?.trips[0]?.seatPrice ?? null,
      unit: L('للمقعد', 'per seat'),
      live: counts.rides !== null && counts.rides > 0,
    },
    {
      key: 'offers',
      href: '/offers',
      image: IMG.food,
      alt: L('طبق أكل على سطح رمادي', 'A plate of food on a grey surface'),
      type: L('عروض', 'Offers'),
      title: L('عروض من مطاعم موثّقة', 'Offers from verified kitchens'),
      provider: L('من مطاعم موثّقة', 'from verified restaurants'),
      meta: counts.offers === null ? DASH : counts.offers > 0 ? `${counts.offers} ${countLabel(counts.offers, { ar: { one: 'عرض متاح', two: 'عرضين متاحين', few: 'عروض متاحة', many: 'عرض متاح' }, en: { one: 'live', many: 'live' } }, locale)}` : L('لسه مفيش منشور', 'nothing published yet'),
      price: collections?.offers[0]?.price ?? null,
      unit: L('للعرض', 'per offer'),
      live: counts.offers !== null && counts.offers > 0,
    },
    {
      key: 'study',
      href: '/study-spots',
      image: IMG.desk,
      alt: L('مكتب خشب جنب شباك بنور طبيعي', 'A wooden desk by a window'),
      type: L('مذاكرة', 'Study spots'),
      title: L('أماكن مذاكرة بالصور والمواعيد', 'Study spots with photos and hours'),
      provider: L('أماكن قريبة من الجامعة', 'places near campus'),
      meta: counts.study === null ? DASH : counts.study > 0 ? `${counts.study} ${countLabel(counts.study, { ar: { one: 'مكان منشور', two: 'مكانين منشورين', few: 'أماكن منشورة', many: 'مكان منشور' }, en: { one: 'published place', many: 'published places' } }, locale)}` : L('لسه مفيش منشور', 'nothing published yet'),
      price: collections?.studySpots[0]?.priceFrom ?? null,
      unit: L('للدخول', 'entry'),
      live: counts.study !== null && counts.study > 0,
    },
  ];

  return (
    <div className="s6" ref={root}>
      <PreviewBar />
      <header className="s6__header">
        <div className="s6__container s6__headerin">
          <Logo />
          <nav className="s6__nav" aria-label={L('أقسام الموقع', 'Sections')}>
            <Link to="/">{L('الرئيسية', 'Home')}</Link>
            <Link to="/housing">{L('السكن', 'Housing')}</Link>
            <Link to="/transport">{L('الرحلات', 'Rides')}</Link>
            <Link to="/study-spots">{L('المذاكرة', 'Study spots')}</Link>
            <Link to="/offers">{L('العروض', 'Offers')}</Link>
            <Link to="/cafes">{L('الكافيهات', 'Cafes')}</Link>
            <Link to="/about">{L('عن سهل', 'About')}</Link>
          </nav>
          <div className="s6__headeractions">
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
                navigate(`/assistant?q=${encodeURIComponent(term)}`);
              }}
            noValidate
          >
              <label className="sahl-search__label" htmlFor="home-search">
                {L('بحث في سهل', 'Search SAHL')}
              </label>
              <input
                id="home-search"
                name="q"
                type="search"
                className="sahl-search__input"
                placeholder={L('ابحث في سهل', 'Search SAHL')}
                autoComplete="off"
              />
              <button type="submit" className="sahl-search__go" aria-label={L('ابدأ البحث', 'Run search')}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                  <circle cx="11" cy="11" r="6.5" stroke="currentColor" strokeWidth="1.7" />
                  <path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                </svg>
              </button>
            </form>
            <button
              type="button"
              className="sahl-searchtoggle"
              aria-label={L('بحث في سهل', 'Search SAHL')}
              aria-expanded={searchOpen}
              onClick={() => setSearchOpen((value) => !value)}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
                <circle cx="11" cy="11" r="6.5" stroke="currentColor" strokeWidth="1.7" />
                <path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </button>
            {account ? (
              <Link className="s6__btn s6__btn--small" to={ROLE_HOME_PATH[account.role]}>
                {L('حسابي', 'My account')}
              </Link>
            ) : (
              <>
                <Link className="s6__signin" to="/login">
                  {L('دخول', 'Sign in')}
                </Link>
                <Link className="s6__btn s6__btn--small" to="/register">
                  {L('ابدأ حساب', 'Create account')}
                </Link>
              </>
            )}
            <button
              type="button"
              className="s6__burger"
              aria-label={L('القائمة', 'Menu')}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((value) => !value)}
            >
              {menuOpen ? (
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
                  <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </header>

      {menuOpen && (
        <>
          <button
            type="button"
            className="s6__scrim"
            aria-label={L('إغلاق القائمة', 'Close the menu')}
            onClick={() => setMenuOpen(false)}
          />
          <nav className="s6__drawer" aria-label={L('أقسام الموقع', 'Sections')}>
            {[
              { to: '/housing', label: L('السكن', 'Housing'), Icon: HomeIcon },
              { to: '/transport', label: L('الرحلات', 'Rides'), Icon: BusIcon },
              { to: '/study-spots', label: L('المذاكرة', 'Study spots'), Icon: BookIcon },
              { to: '/offers', label: L('العروض', 'Offers'), Icon: TagIcon },
              { to: '/services', label: L('كل الخدمات', 'All services'), Icon: ListIcon },
              { to: '/about', label: L('عن سهل', 'About'), Icon: InfoIcon },
              { to: '/faq', label: L('الأسئلة الشائعة', 'FAQ'), Icon: FileIcon },
              { to: '/contact', label: L('تواصل معنا', 'Contact'), Icon: UsersIcon },
            ].map(({ to, label, Icon }) => (
              <Link key={to} to={to} className="s6__drawerlink" onClick={() => setMenuOpen(false)}>
                <span className="s6__drawericon" aria-hidden="true">
                  <Icon size={19} />
                </span>
                {label}
              </Link>
            ))}
            <div className="s6__draweract">
              {account ? (
                <Link className="s6__btn s6__btn--small" to={ROLE_HOME_PATH[account.role]} onClick={() => setMenuOpen(false)}>
                  {L('حسابي', 'My account')}
                </Link>
              ) : (
                <>
                  <Link className="s6__btn s6__btn--outline" to="/login" onClick={() => setMenuOpen(false)}>
                    {L('دخول', 'Sign in')}
                  </Link>
                  <Link className="s6__btn s6__btn--small" to="/register" onClick={() => setMenuOpen(false)}>
                    {L('ابدأ حساب', 'Create account')}
                  </Link>
                </>
              )}
            </div>
          </nav>
        </>
      )}

      <main id="main">
      <section className="s6__hero">
        <div className="s6__heroimg">
          <img {...imageProps(IMG.light, CARD_WIDTHS, '100vw')} alt={L('شباك بنور الشمس على حيطة فاضية', 'A window with sunlight across an empty wall')} fetchPriority="high" decoding="async" />
        </div>
        <div className="s6__container s6__heroin">
          <p className="s6__heroeyebrow" data-reveal>
            {L('طنطا · جامعة طنطا', 'Tanta · Tanta University')}
          </p>
          <h1 className="s6__herotitle" data-reveal style={{ ['--d' as string]: '60ms' }}>
            {L('مشوارك، سكنك، وأكلك.', 'Your ride, your room, your food.')}
          </h1>
          <p className="s6__herosub" data-reveal style={{ ['--d' as string]: '120ms' }}>
            {L(
              'منصة طلاب طنطا: مقعد في رحلة، أوضة قريبة من الجامعة، وأكل بسعر الطلبة.',
              'For Tanta’s students: a seat on a ride, a room near campus, and food at student prices.',
            )}
          </p>
          <p className="s6__heroline" data-reveal style={{ ['--d' as string]: '150ms' }}>
            {L(
              'السعر بيظهر قبل الطلب، وصاحب الخدمة لازم يكون موثّق، وكل حاجة على الخريطة جوّه طنطا.',
              'The price shows before you ask, every provider is verified, and everything sits on the map inside Tanta.',
            )}
          </p>
          <ul className="s6__heropills" data-reveal style={{ ['--d' as string]: '170ms' }}>
            <li>{L('سكن', 'Housing')}</li>
            <li>{L('رحلات', 'Rides')}</li>
            <li>{L('عروض', 'Offers')}</li>
            <li>{L('أماكن مذاكرة', 'Study spots')}</li>
          </ul>
          <div className="s6__heroact" data-reveal style={{ ['--d' as string]: '180ms' }}>
            <Link className="s6__btn s6__btn--onphoto" to={account ? ROLE_HOME_PATH[account.role] : '/register'}>
              {account ? L('حسابي', 'My account') : L('ابدأ بحساب', 'Start an account')}
            </Link>
            <Link className="s6__btn s6__btn--outline-light" to="/services">
              {L('شوف الخدمات', 'See the services')}
            </Link>
          </div>
          <p className="s6__herocounts" data-reveal style={{ ['--d' as string]: '240ms' }}>
            <span>
              <b data-count data-to={counts.housing === null ? undefined : String(counts.housing)}>
                {counts.housing ?? DASH}
              </b>{' '}
              {L('عقار منشور', counts.housing === 1 ? 'property published' : 'properties published')}
            </span>
            <span>
              <b data-count data-to={counts.rides === null ? undefined : String(counts.rides)}>
                {counts.rides ?? DASH}
              </b>{' '}
              {L('رحلة منشورة', counts.rides === 1 ? 'ride published' : 'rides published')}
            </span>
            <span>
              <b data-count data-to={counts.offers === null ? undefined : String(counts.offers)}>
                {counts.offers ?? DASH}
              </b>{' '}
              {L('عرض متاح', counts.offers === 1 ? 'offer live' : 'offers live')}
            </span>
            {/* The fourth service had no number of its own, so the hero counted
                three of the four things the site offers (review, 22 Dec 2026). */}
            <span>
              <b data-count data-to={counts.study === null ? undefined : String(counts.study)}>
                {counts.study ?? DASH}
              </b>{' '}
              {L('مكان مذاكرة', counts.study === 1 ? 'study spot' : 'study spots')}
            </span>
          </p>
        </div>
      </section>

      <div className="s6__trust">
        <div className="s6__container s6__trustin">
          {[
            L('مراجعة بشرية لكل مزوّد', 'every provider reviewed by hand'),
            L('السعر مثبت قبل الطلب', 'the price is fixed before you ask'),
            L('أرقام من الجداول مباشرة', 'figures read from the tables'),
            L('طلاب جامعة طنطا', 'Tanta University students'),
            L('الغربية · طنطا', 'Gharbia · Tanta'),
          ].map((item) => (
            <span className="s6__trustitem" key={item}>
              <Check />
              {item}
            </span>
          ))}
        </div>
      </div>

      {state.status === 'error' && (
        <div className="s6__container" style={{ paddingBlock: 'var(--s6-5)' }}>
          <p
            role="alert"
            style={{
              border: '1px solid #fde4e1',
              background: '#fef3f2',
              color: '#911b14',
              padding: '14px 18px',
              fontSize: '0.95rem',
              lineHeight: 1.7,
            }}
          >
            {L(
              'مش قادرين نقرا قاعدة البيانات دلوقتي، فالأرقام والصفوف تحت ناقصة. جرّب تحديث الصفحة بعد شوية.',
              'The database cannot be read right now, so the figures and rows below are incomplete. Reload in a moment.',
            )}
          </p>
        </div>
      )}

      <section className="s6__section">
        <div className="s6__container">
          <div className="s6__sectionhead">
            <p className="s6__eyebrow">{L('الخدمات', 'The services')}</p>
            <h2 className="s6__sectiontitle" data-reveal>
              {L('أربع خدمات، وكلها بسعر ظاهر', 'Four services, every one with the price showing')}
            </h2>
            <p className="s6__sectionline" data-reveal style={{ ['--d' as string]: '60ms' }}>
              {L(
                'كل خدمة ليها صفحتها، وكل طلب ليه حالة، وكل صاحب خدمة بيتوثّق قبل ما ينشر.',
                'Each service has its own page, every request has a state, and every provider is verified before publishing.',
              )}
            </p>
          </div>
          <div className="s6__rail">
            {services.map((service, index) => (
              <Link className="s6__card" to={service.href} key={service.key} data-reveal style={{ ['--d' as string]: `${index * 60}ms` }}>
                <span className="s6__cardimg">
                  <img {...imageProps(service.image, CARD_WIDTHS)} alt={service.alt} loading={index > 1 ? 'lazy' : undefined} decoding="async" />
                </span>
                <span className="s6__cardbody">
                  <span className="s6__cardtype">{service.type}</span>
                  <span className="s6__cardtitle">{service.title}</span>
                  <span className="s6__cardprovider">{service.provider}</span>
                  <span className="s6__cardmeta">
                    {service.price ? <span className="s6__cardprice">{formatMoney(service.price, locale)}</span> : null}
                    {service.price ? <span>{service.unit}</span> : null}
                    <span className={service.price ? 's6__dot' : ''}>{service.meta}</span>
                  </span>
                </span>
              </Link>
            ))}
          </div>
          <div className="s6__sectionfoot">
            <Link className="s6__textlink" to="/services">
              {L('كل الخدمات', 'All the services')}
            </Link>
            <span className="s6__eyebrow">{L('الأسعار من الجداول', 'prices from the tables')}</span>
          </div>
        </div>
      </section>

      {/* An empty rail under a heading is a page telling a visitor the
              platform is empty. The section appears only when there is
              something in it (deploy review, 25 Dec 2026). */}
      {((collections?.properties?.length ?? 0) + (collections?.trips?.length ?? 0)) > 0 && (
      <section className="s6__section s6__section--paper">
          <div className="s6__container">
            <div className="s6__sectionhead">
              <p className="s6__eyebrow">{L('من المنصة', 'From the platform')}</p>
              <h2 className="s6__sectiontitle" data-reveal>
                {L('اللي منشور النهاردة', 'What is published today')}
              </h2>
              <p className="s6__sectionline" data-reveal style={{ ['--d' as string]: '60ms' }}>
                {L(
                  'الصفوف اللي تحت اتسجلت للتجربة على قاعدة البيانات أثناء التجهيز، مش حجوزات حقيقية.',
                  'The rows below were recorded as test data on the database while the platform is being built. They are not real bookings.',
                )}
              </p>
            </div>

            <div className="s6__rail">
              {collections && collections.properties.length > 0 ? (
                collections.properties.slice(0, 4).map((property, index) => (
                  <Link className="s6__card" to={`/housing/${property.id}`} key={property.id} data-reveal style={{ ['--d' as string]: `${index * 50}ms` }}>
                    <span className="s6__cardbody">
                      <span className="s6__cardtype">{L('سكن', 'Housing')}</span>
                      <span className="s6__cardtitle">{locale === 'en' && property.titleEn ? property.titleEn : property.title}</span>
                      <span className="s6__cardprovider">{property.area ? placeLabel(property.area, locale) : L('طنطا', 'Tanta')}</span>
                      <span className="s6__cardmeta">
                        <span className="s6__cardprice">{formatMoney(property.monthlyRent, locale)}</span>
                        <span>{L('في الشهر', 'per month')}</span>
                        <span className="s6__dot">
                          {property.rooms} {property.rooms === 1 ? L('غرفة', 'room') : L('غرف', 'rooms')}
                        </span>
                      </span>
                    </span>
                  </Link>
                ))
              ) : (
                /* The counter above already says how many are published; an empty
                   rail here is a short list, not an empty platform. */
                <p className="s6__sectionline">
                  {counts.housing && counts.housing > 0
                    ? L('الوحدات معروضة في صفحة السكن.', 'The units are on the housing page.')
                    : L('مفيش وحدات منشورة دلوقتي.', 'Nothing published right now.')}
                </p>
              )}
            </div>

            <div className="s6__rail" style={{ marginTop: 'var(--s6-4)' }}>
              {collections && collections.trips.length > 0 ? (
                collections.trips.slice(0, 4).map((trip, index) => (
                  <Link className="s6__card" to={`/transport/${trip.id}`} key={trip.id} data-reveal style={{ ['--d' as string]: `${index * 50}ms` }}>
                    <span className="s6__cardbody">
                      <span className="s6__cardtype">{L('رحلة', 'Ride')}</span>
                      <span className="s6__cardtitle">
                        {placeLabel(trip.originLabel, locale)} {locale === 'ar' ? '←' : '→'} {placeLabel(trip.destinationLabel, locale)}
                      </span>
                      <span className="s6__cardprovider">{localized(trip.driverName, trip.driverNameEn, locale)}</span>
                      <span className="s6__cardmeta">
                        <span className="s6__cardprice">{formatMoney(trip.seatPrice, locale)}</span>
                        <span>{L('للمقعد', 'per seat')}</span>
                        <span className="s6__dot">
                          {trip.seatsAvailable} {L('مقعد', 'seats')}
                        </span>
                      </span>
                    </span>
                  </Link>
                ))
              ) : (
                <p className="s6__sectionline">
                  {counts.rides && counts.rides > 0
                    ? L('الرحلات معروضة في صفحة المواصلات.', 'The rides are on the transport page.')
                    : L('مفيش رحلات منشورة دلوقتي.', 'Nothing published right now.')}
                </p>
              )}
            </div>

            <div className="s6__sectionfoot">
              <Link className="s6__textlink" to="/housing">
                {L('افتح السكن', 'Open housing')}
              </Link>
              <Link className="s6__textlink" to="/transport">
                {L('افتح الرحلات', 'Open rides')}
              </Link>
            </div>
          </div>
        </section>
      )}

      <section className="s6__section">
        <div className="s6__container">
          <div className="s6__sectionhead">
            <p className="s6__eyebrow">{L('الخطوات', 'The steps')}</p>
            <h2 className="s6__sectiontitle" data-reveal>
              {L('إزاي بتبدأ', 'How it starts')}
            </h2>
          </div>
          <div className="s6__steps">
            {[
              {
                n: '01',
                title: L('حساب وكارنيه', 'An account and a student card'),
                text: L('بتسجل ببياناتك وبريدك، وبتأكد رقمك، وبتدخل على حسابك.', 'You register with your details and email, confirm your number, and sign in.'),
                specs: [L('5 دقايق', 'five minutes'), L('من غير رسوم', 'no fees'), L('تأكيد على الرقم', 'phone confirmed')],
              },
              {
                n: '02',
                title: L('تختار وتطلب', 'You choose and ask'),
                text: L('مقعد أو أوضة أو عرض. السعر بيظهر قبل الطلب وصاحب الخدمة موثّق.', 'A seat, a room or an offer. The price shows before you ask and the provider is verified.'),
                specs: [L('السعر ظاهر قبل الطلب', 'price before you ask'), L('مزوّد موثّق', 'verified provider'), L('تفاصيل كاملة', 'full details')],
              },
              {
                n: '03',
                title: L('بيوصلك رد', 'You get an answer'),
                text: L('كل طلب له حالة، وكل رد بيتسجل في حسابك.', 'Every request has a state, and every answer is recorded on your account.'),
                specs: [L('حالة لكل طلب', 'a state per request'), L('كل رد مسجل', 'every answer logged'), L('من غير مكالمات', 'no phone calls')],
              },
            ].map((step, index) => (
              <div className="s6__step" key={step.n} data-reveal style={{ ['--d' as string]: `${index * 70}ms` }}>
                <span className="s6__stepnum">{step.n}</span>
                <p className="s6__steptitle">{step.title}</p>
                <p className="s6__steptext">{step.text}</p>
                <ul className="s6__stepspecs">
                  {step.specs.map((spec) => (
                    <li key={spec}>{spec}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="s6__stats">
        <div className="s6__container s6__statsin">
          <div className="s6__statshead">
            <p className="s6__eyebrow" style={{ color: 'var(--s6-mint)' }}>
              {L('المنصة في أرقام', 'The platform in numbers')}
            </p>
            <h2 data-reveal>{L('أرقام من الجداول، مش أمثلة.', 'Figures from the tables, not examples.')}</h2>
            <p>
              {L(
                'كل رقم هنا مقروء من قاعدة البيانات لحظة فتح الصفحة.',
                'Every figure here is read from the database as the page opens.',
              )}
            </p>
          </div>
          <div className="s6__statsgrid">
            {[
              [counts.housing ?? DASH, L('عقار منشور', 'properties published')],
              [counts.rides ?? DASH, L('رحلة منشورة', 'rides published')],
              [counts.offers ?? DASH, L('عرض متاح', 'offers live')],
              [counts.study ?? DASH, L('مكان مذاكرة', 'study spots')],
            ].map(([value, label]) => (
              <div className="s6__stat" key={String(label)}>
                <b data-count data-to={String(value)}>
                  {value}
                </b>
                <span>{label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="s6__section">
        <div className="s6__container">
          <div className="s6__sectionhead">
            <p className="s6__eyebrow">{L('ابدأ من هنا', 'Start here')}</p>
            <h2 className="s6__sectiontitle" data-reveal>
              {L('إيه اللي محتاجه النهاردة؟', 'What do you need today?')}
            </h2>
          </div>
          <div className="s6__actions">
            {[
              {
                href: '/housing',
                title: L('أوضة قريبة من الجامعة', 'A room near campus'),
                text: L('شوف الوحدات المتاحة بسعرها في الشهر، وابعت طلب على اللي يناسبك.', 'See the units available with the monthly price, and send a request on the one that fits.'),
              },
              {
                href: '/transport',
                title: L('مقعد في رحلة', 'A seat on a ride'),
                text: L('اختار المسار والموعد، وشوف سعر المقعد قبل ما تحجز.', 'Pick the route and the time, and see the seat price before you book.'),
              },
              {
                href: '/offers',
                title: L('أكل وعروض', 'Food and offers'),
                text: L('عروض من مطاعم موثّقة بسعرها النهائي، استلام أو توصيل.', 'Offers from verified kitchens at their final price, pickup or delivery.'),
              },
            ].map((action, index) => (
              <Link
                className="s6__action"
                to={action.href}
                key={action.href}
                data-reveal
                style={{ ['--d' as string]: `${index * 60}ms` }}
              >
                <p className="s6__actiontitle">{action.title}</p>
                <p className="s6__actiontext">{action.text}</p>
                <span className="s6__actiongo" aria-hidden="true">
                  {locale === 'ar' ? '←' : '→'}
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {account ? (
        <section className="s6__section s6__quick">
          <div className="s6__container">
            <div className="s6__sectionhead">
              <p className="s6__eyebrow">{L('خدماتك', 'Your services')}</p>
              <h2 className="s6__sectiontitle" data-reveal>
                {L('إيه اللي محتاجه النهاردة؟', 'What do you need today?')}
              </h2>
              <p className="s6__sectionline" data-reveal style={{ ['--d' as string]: '60ms' }}>
                {L(
                  'الحساب واحد، والخدمات أربعة. اختار اللي محتاجه وروح على طول.',
                  'One account, four services. Pick what you need and go straight there.',
                )}
              </p>
            </div>
            <div className="s6__quickgrid">
              <Link className="s6__quickcard s6__quickcard--offer" to="/offers" data-reveal>
                <span className="s6__quicktop">
                  <span className="s6__quickicon" aria-hidden="true"><TagIcon size={20} /></span>
                  {bestOffer?.discountLabel ? (
                    <span className="s6__quickbadge">
                      {L(`خصم تجريبي ${bestOffer.discountLabel}`, `Demo discount ${bestOffer.discountLabel}`)}
                    </span>
                  ) : null}
                </span>
                <span className="s6__quicktitle">{L('العروض', 'Offers')}</span>
                <span className="s6__quickmeta">
                  {bestOffer
                    ? `${bestOffer.title} · ${bestOffer.providerName}`
                    : L('مفيش عرض منشور دلوقتي', 'No offer published right now')}
                </span>
              </Link>
              {[
                { href: '/transport', Icon: BusIcon, title: L('المواصلات', 'Rides'), meta: counts.rides === null ? DASH : counts.rides > 0 ? `${counts.rides} ${countLabel(counts.rides, { ar: { one: 'رحلة منشورة', two: 'رحلتين منشورتين', few: 'رحلات منشورة', many: 'رحلة منشورة' }, en: { one: 'published ride', many: 'published rides' } }, locale)}` : L('لسه مفيش رحلات', 'no rides yet') },
                { href: '/housing', Icon: HomeIcon, title: L('السكن', 'Housing'), meta: counts.housing === null ? DASH : counts.housing > 0 ? `${counts.housing} ${countLabel(counts.housing, { ar: { one: 'وحدة منشورة', two: 'وحدتين منشورتين', few: 'وحدات منشورة', many: 'وحدة منشورة' }, en: { one: 'published home', many: 'published homes' } }, locale)}` : L('لسه مفيش وحدات', 'no units yet') },
                { href: '/study-spots', Icon: BookIcon, title: L('المذاكرة', 'Study spots'), meta: counts.study === null ? DASH : counts.study > 0 ? `${counts.study} ${countLabel(counts.study, { ar: { one: 'مكان منشور', two: 'مكانين منشورين', few: 'أماكن منشورة', many: 'مكان منشور' }, en: { one: 'published place', many: 'published places' } }, locale)}` : L('لسه مفيش أماكن', 'no places yet') },
              ].map(({ href, Icon, title, meta }) => (
                <Link className="s6__quickcard" to={href} key={href} data-reveal>
                  <span className="s6__quicktop">
                    <span className="s6__quickicon" aria-hidden="true"><Icon size={20} /></span>
                  </span>
                  <span className="s6__quicktitle">{title}</span>
                  <span className="s6__quickmeta">{meta}</span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      ) : (
      <section className="s6__band">
        <div className="s6__bandimg">
          <img {...imageProps(IMG.room, CARD_WIDTHS)} alt={L('أوضة فاضية بنور النهار على الأرض الخشب', 'An empty room with daylight across a wooden floor')} loading="lazy" decoding="async" />
        </div>
        <div className="s6__bandtype">
          <h2 data-reveal>{L('ابدأ من حساب واحد', 'Start from one account')}</h2>
          <p data-reveal style={{ ['--d' as string]: '70ms' }}>
            {L(
              'بتسجل مرة، وبتستخدم الحساب في السكن والرحلات والعروض والمذاكرة، وبتتابع كل طلب من مكان واحد.',
              'Register once, and use the account for housing, rides, offers and study spots, tracking every request from one place.',
            )}
          </p>
          <div data-reveal style={{ ['--d' as string]: '130ms' }}>
            <Link className="s6__btn s6__btn--onphoto" to="/register">
              {L('ابدأ بحساب', 'Start an account')}
            </Link>
          </div>
        </div>
      </section>
      )}

      </main>

      <footer className="s6__footer">
        <div className="s6__container s6__footerin">
          <div className="s6__footcols">
            <div className="s6__footcol">
              <p className="s6__foothead">{L('الخدمات', 'Services')}</p>
              <Link to="/housing">{L('السكن', 'Housing')}</Link>
              <Link to="/transport">{L('الرحلات', 'Rides')}</Link>
              <Link to="/study-spots">{L('المذاكرة', 'Study spots')}</Link>
              <Link to="/offers">{L('العروض', 'Offers')}</Link>
              <Link to="/cafes">{L('الكافيهات', 'Cafes')}</Link>
            </div>
            <div className="s6__footcol">
              <p className="s6__foothead">{L('الحساب', 'Account')}</p>
              {account ? (
                <Link to={ROLE_HOME_PATH[account.role]}>{L('حسابي', 'My account')}</Link>
              ) : (
                <>
                  <Link to="/register">{L('حساب جديد', 'New account')}</Link>
                  <Link to="/login">{L('دخول', 'Sign in')}</Link>
                </>
              )}
              <Link to="/verify">{L('تأكيد الرقم', 'Verify your number')}</Link>
              <Link to="/dashboard/student">{L('حسابي', 'My account')}</Link>
            </div>
            <div className="s6__footcol">
              <p className="s6__foothead">{L('عن سهل', 'About SAHL')}</p>
              <Link to="/about">{L('عن المنصة', 'About the platform')}</Link>
              <Link to="/services">{L('الخدمات', 'Services')}</Link>
              <Link to="/contact">{L('تواصل معنا', 'Contact')}</Link>
            </div>
            <div className="s6__footcol">
              <p className="s6__foothead">{L('المساعدة', 'Help')}</p>
              <Link to="/faq">{L('أسئلة متكررة', 'FAQ')}</Link>
              <Link to="/transport-policy">{L('سياسة الرحلات', 'Ride policy')}</Link>
              <Link to="/payment-policy">{L('سياسة الدفع', 'Payment policy')}</Link>
              <Link to="/privacy">{L('الخصوصية', 'Privacy')}</Link>
            </div>
            {/* The fifth column, beside the other four: an invented address or
                number is a promise the platform cannot keep, so the column
                points at the pages that answer a question (review, 22 Dec 2026). */}
            <div className="s6__footcol s6__footcol--contact">
              <p className="s6__foothead">{L('تواصل معنا', 'Contact us')}</p>
              <Link to="/contact">{L('صفحة التواصل', 'Contact page')}</Link>
              <Link to="/faq">{L('الأسئلة الشائعة', 'FAQ')}</Link>
              <Link to="/about">{L('عن سهل', 'About SAHL')}</Link>
            </div>
          </div>
          <div className="s6__footbottom">
            <span>{L('سهل · منصة طلاب طنطا · الغربية', 'SAHL · for Tanta’s students · Gharbia')}</span>
            <span>{L('عربي · إنجليزي', 'Arabic · English')}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
