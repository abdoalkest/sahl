import { Link } from 'react-router-dom';
import { formatMoney } from '../../../lib/format';
import { useSceneMotion } from './motion';
import { HOME_IMAGES, useHomeData } from './useHomeData';
import '../../../styles/engineered.css';

/** Direction 3: dense and engineered. Strict grid, many small elements, a system. */
export function EngineeredHome() {
  const root = useSceneMotion<HTMLDivElement>();
  const { collections, counts, locale, toggleLocale, L } = useHomeData();

  const ticker = [
    L(`${counts?.housing ?? 0} عقار منشور`, `${counts?.housing ?? 0} properties published`),
    L(`${counts?.rides ?? 0} رحلة منشورة`, `${counts?.rides ?? 0} rides published`),
    L(`${counts?.offers ?? 0} عرض متاح`, `${counts?.offers ?? 0} offers live`),
    L(`${counts?.study ?? 0} مكان مذاكرة`, `${counts?.study ?? 0} study spots`),
    L('كل سعر بيظهر قبل الطلب', 'every price shows before you ask'),
    L('كل صاحب خدمة موثّق', 'every provider is verified'),
  ];

  const specs = [
    [L('المدينة', 'City'), L('طنطا', 'Tanta')],
    [L('الجامعة', 'University'), L('جامعة طنطا', 'Tanta University')],
    [L('اللغة', 'Language'), L('عربي / إنجليزي', 'Arabic / English')],
    [L('الرسوم', 'Fees'), L('من غير رسوم على الطالب', 'no fee for students')],
  ];

  const rows = [
    {
      n: '01',
      name: L('السكن', 'Housing'),
      what: L('أوضة أو شقة قريبة من الجامعة، بصور حقيقية وسعر واضح.', 'A room or flat near campus, with real photos and a clear rent.'),
      from: collections?.properties[0]?.monthlyRent ?? null,
      unit: L('في الشهر', 'per month'),
      status: counts && counts.housing > 0 ? L('منشور', 'published') : L('لسه', 'empty'),
      image: HOME_IMAGES.room,
      href: '/housing',
    },
    {
      n: '02',
      name: L('الرحلات', 'Rides'),
      what: L('مقعد في رحلة بين طنطا والجامعة والمدن اللي حواليها.', 'A seat on a ride between Tanta, the university and the towns around it.'),
      from: collections?.trips[0]?.seatPrice ?? null,
      unit: L('للمقعد', 'per seat'),
      status: counts && counts.rides > 0 ? L('منشور', 'published') : L('لسه', 'empty'),
      image: HOME_IMAGES.road,
      href: '/transport',
    },
    {
      n: '03',
      name: L('العروض', 'Offers'),
      what: L('خصومات من مطاعم موثّقة، للاستلام أو التوصيل.', 'Discounts from verified kitchens, for pickup or delivery.'),
      from: collections?.offers[0]?.price ?? null,
      unit: L('للعرض', 'per offer'),
      status: counts && counts.offers > 0 ? L('متاح', 'live') : L('لسه', 'empty'),
      image: HOME_IMAGES.food,
      href: '/offers',
    },
    {
      n: '04',
      name: L('المذاكرة', 'Study spots'),
      what: L('أماكن مذاكرة بالصور والمواعيد والسعر، من غير ما تسأل حد.', 'Study spots with photos, hours and a price, without asking anyone.'),
      from: collections?.studySpots[0]?.priceFrom ?? null,
      unit: L('للدخول', 'entry'),
      status: counts && counts.study > 0 ? L('منشور', 'published') : L('لسه', 'empty'),
      image: HOME_IMAGES.desk,
      href: '/study-spots',
    },
  ];

  const stats = [
    { value: counts?.housing ?? 0, label: L('عقار', 'properties') },
    { value: counts?.rides ?? 0, label: L('رحلة', 'rides') },
    { value: counts?.offers ?? 0, label: L('عرض', 'offers') },
    { value: counts?.study ?? 0, label: L('مكان مذاكرة', 'study spots') },
  ];

  return (
    <div className="en" ref={root}>
      <header className="en__bar">
        <div className="en__barin">
          <Link className="en__mark" to="/">
            {L('سهل', 'SAHL')}
          </Link>
          <nav className="en__links" aria-label={L('أقسام الموقع', 'Sections')}>
            <Link to="/housing">{L('السكن', 'Housing')}</Link>
            <Link to="/transport">{L('الرحلات', 'Rides')}</Link>
            <Link to="/study-spots">{L('المذاكرة', 'Study spots')}</Link>
            <Link to="/offers">{L('العروض', 'Offers')}</Link>
          </nav>
          <div className="en__side">
            <button type="button" className="en__lang" onClick={toggleLocale}>
              {locale === 'ar' ? 'EN' : 'AR'}
            </button>
            <Link className="en__signin" to="/login">
              {L('دخول', 'Sign in')}
            </Link>
          </div>
        </div>
        <div className="en__ticker" aria-hidden="true">
          <div className="en__tickerrow">
            {[...ticker, ...ticker].map((item, index) => (
              <span key={`${item}-${index}`}>
                {item}
                <i />
              </span>
            ))}
          </div>
        </div>
      </header>

      <section className="en__hero">
        <div className="en__heroleft">
          <p className="en__label">{L('منصة طلاب طنطا', 'The platform for Tanta’s students')}</p>
          <h1 data-reveal>
            {L('مشوارك، سكنك، وأكلك.', 'Your ride, your room, your food.')}
          </h1>
          <p className="en__sub" data-reveal style={{ ['--d' as string]: '70ms' }}>
            {L(
              'مقعد في رحلة، أوضة قريبة من الجامعة، وأكل بسعر الطلبة. السعر بيظهر قبل الطلب، وصاحب الخدمة لازم يكون موثّق.',
              'A seat on a ride, a room near campus, and food at student prices. The price shows before you ask, and every provider has to be verified.',
            )}
          </p>
          <div className="en__act" data-reveal style={{ ['--d' as string]: '130ms' }}>
            <Link className="en__cta" to="/register">
              {L('ابدأ بحساب', 'Start an account')}
            </Link>
            <Link className="en__textlink" to="/services">
              {L('شوف الخدمات', 'See the services')}
            </Link>
          </div>
          <dl className="en__specs">
            {specs.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="en__heroright" data-reveal style={{ ['--d' as string]: '90ms' }}>
          <div className="en__heroimg" data-parallax="0.04">
            <img src={HOME_IMAGES.light} alt={L('شباك بنور الشمس على حيطة فاضية', 'A window with sunlight across an empty wall')} />
          </div>
          <p className="en__caption">{L('نور النهار على حيطة فاضية.', 'Daylight on an empty wall.')}</p>
          <div className="en__chips">
            <span>{L(`${counts?.housing ?? 0} عقار`, `${counts?.housing ?? 0} properties`)}</span>
            <span>{L(`${counts?.rides ?? 0} رحلة`, `${counts?.rides ?? 0} rides`)}</span>
            <span>{L(`${counts?.offers ?? 0} عرض`, `${counts?.offers ?? 0} offers`)}</span>
            <span>{L('موثّق قبل النشر', 'verified first')}</span>
          </div>
        </div>
      </section>

      <section className="en__stats" aria-label={L('أرقام من الجداول', 'Figures from the tables')}>
        {stats.map((stat) => (
          <div key={stat.label}>
            <b data-count data-to={String(stat.value)}>
              {stat.value}
            </b>
            <span>{stat.label}</span>
          </div>
        ))}
        <div className="en__statnote">
          <span>{L('من الجداول مباشرة', 'read from the tables')}</span>
        </div>
      </section>

      <section className="en__table" aria-label={L('الخدمات', 'The services')}>
        <div className="en__tablehead">
          <p className="en__label">{L('الخدمات', 'The services')}</p>
          <p className="en__tablenote">{L('أربع خدمات، كل واحدة بسعرها وحالتها.', 'Four services, each with its own price and state.')}</p>
        </div>
        <div className="en__rows">
          {rows.map((row) => (
            <Link className="en__row" to={row.href} key={row.n} data-reveal>
              <span className="en__rowindex">{row.n}</span>
              <span className="en__rowthumb">
                <img src={row.image} alt="" loading="lazy" />
              </span>
              <span className="en__rowmain">
                <span className="en__rowname">{row.name}</span>
                <span className="en__rowwhat">{row.what}</span>
              </span>
              <span className="en__rowprice">
                {row.from ? (
                  <>
                    <b>{formatMoney(row.from, locale)}</b>
                    <i>{row.unit}</i>
                  </>
                ) : (
                  <i>{L('لسه مفيش سعر', 'no price yet')}</i>
                )}
              </span>
              <span className={`en__rowstatus ${row.status === L('لسه', 'empty') ? 'is-empty' : ''}`}>{row.status}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="en__how" aria-label={L('إزاي بتبدأ', 'How it starts')}>
        <div className="en__howhead">
          <p className="en__label">{L('إزاي بتبدأ', 'How it starts')}</p>
          <h2 data-reveal>{L('ثلاث خطوات، وكل خطوة مسجلة.', 'Three steps, and each one is recorded.')}</h2>
        </div>
        <div className="en__howgrid">
          <div data-reveal>
            <span className="en__howindex">01</span>
            <h3>{L('حساب وكارنيه', 'An account and a student card')}</h3>
            <p>{L('بتسجل ببياناتك وبريدك، وبتأكد رقمك.', 'You register with your details and email, then confirm your number.')}</p>
            <p className="en__howmeta">{L('من غير رسوم', 'no fees')}</p>
          </div>
          <div data-reveal style={{ ['--d' as string]: '70ms' }}>
            <span className="en__howindex">02</span>
            <h3>{L('تختار وتطلب', 'You choose and ask')}</h3>
            <p>{L('مقعد أو أوضة أو عرض. السعر بيظهر قبل الطلب.', 'A seat, a room or an offer. The price shows before you ask.')}</p>
            <p className="en__howmeta">{L('السعر مثبت', 'price fixed')}</p>
          </div>
          <div data-reveal style={{ ['--d' as string]: '140ms' }}>
            <span className="en__howindex">03</span>
            <h3>{L('بيوصلك رد', 'You get an answer')}</h3>
            <p>{L('كل طلب له حالة، وكل رد بيتسجل.', 'Every request has a state, and every answer is recorded.')}</p>
            <p className="en__howmeta">{L('كل رد مسجل', 'every answer logged')}</p>
          </div>
        </div>
      </section>

      <section className="en__proof" aria-label={L('اللي منشور النهاردة', 'What is published today')}>
        <div className="en__proofhead">
          <p className="en__label">{L('اللي منشور النهاردة', 'What is published today')}</p>
          <p className="en__proofnote">
            {L(
              'الصفوف اللي تحت اتسجلت للتجربة على قاعدة البيانات أثناء التجهيز، مش حجوزات حقيقية.',
              'The rows below were recorded as test data on the database while the platform is being built. They are not real bookings.',
            )}
          </p>
        </div>
        <div className="en__prooflist">
          <div className="en__proofcols" aria-hidden="true">
            <span>{L('الوحدة', 'item')}</span>
            <span>{L('النوع', 'type')}</span>
            <span>{L('السعر', 'price')}</span>
          </div>
          {collections && collections.properties.length > 0 ? (
            collections.properties.slice(0, 3).map((property) => (
              <p className="en__proofrow" key={property.id}>
                <span>{property.title}</span>
                <span>{L(`${property.rooms} غرف`, `${property.rooms} rooms`)}</span>
                <span className="en__proofnum">{formatMoney(property.monthlyRent, locale)}</span>
              </p>
            ))
          ) : (
            <p className="en__proofrow en__proofrow--empty">{L('مفيش وحدات منشورة دلوقتي.', 'Nothing published right now.')}</p>
          )}
          {collections && collections.trips.length > 0
            ? collections.trips.slice(0, 3).map((trip) => (
                <p className="en__proofrow" key={trip.id}>
                  <span>
                    {trip.originLabel} ← {trip.destinationLabel}
                  </span>
                  <span>{L(`${trip.seatsAvailable} مقعد`, `${trip.seatsAvailable} seats`)}</span>
                  <span className="en__proofnum">{formatMoney(trip.seatPrice, locale)}</span>
                </p>
              ))
            : null}
        </div>
      </section>

      <section className="en__close">
        <div>
          <h2 data-reveal>{L('ابدأ من حساب واحد', 'Start from one account')}</h2>
          <p data-reveal style={{ ['--d' as string]: '70ms' }}>
            {L('بتسجل مرة، وبتستخدمه في السكن والرحلات والعروض والمذاكرة.', 'Register once, and use it for housing, rides, offers and study spots.')}
          </p>
        </div>
        <Link className="en__cta en__cta--light" to="/register" data-reveal style={{ ['--d' as string]: '120ms' }}>
          {L('ابدأ بحساب', 'Start an account')}
        </Link>
      </section>

      <footer className="en__foot">
        <div className="en__foottop">
          <div>
            <p className="en__mark">{L('سهل', 'SAHL')}</p>
            <p className="en__footnote">{L('منصة طلاب طنطا.', 'The platform for Tanta’s students.')}</p>
          </div>
          <nav aria-label={L('الخدمات', 'Services')}>
            <Link to="/housing">{L('السكن', 'Housing')}</Link>
            <Link to="/transport">{L('الرحلات', 'Rides')}</Link>
            <Link to="/study-spots">{L('المذاكرة', 'Study spots')}</Link>
            <Link to="/offers">{L('العروض', 'Offers')}</Link>
          </nav>
          <nav aria-label={L('الموقع', 'The site')}>
            <Link to="/about">{L('عن سهل', 'About')}</Link>
            <Link to="/faq">{L('أسئلة', 'FAQ')}</Link>
            <Link to="/contact">{L('تواصل', 'Contact')}</Link>
            <Link to="/privacy">{L('الخصوصية', 'Privacy')}</Link>
          </nav>
          <nav aria-label={L('الحساب', 'Account')}>
            <Link to="/login">{L('دخول', 'Sign in')}</Link>
            <Link to="/register">{L('حساب جديد', 'New account')}</Link>
            <Link to="/services">{L('الخدمات', 'Services')}</Link>
          </nav>
        </div>
        <p className="en__footline">{L('أسعار وأرقام من الجداول مباشرة.', 'Prices and figures read straight from the tables.')}</p>
      </footer>
    </div>
  );
}
