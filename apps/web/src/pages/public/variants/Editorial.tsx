import { Link } from 'react-router-dom';
import { formatMoney } from '../../../lib/format';
import { useSceneMotion } from './motion';
import { HOME_IMAGES, useHomeData } from './useHomeData';
import '../../../styles/editorial.css';

/** Direction 1: editorial magazine. Photography edge to edge, type is the design. */
export function EditorialHome() {
  const root = useSceneMotion<HTMLDivElement>();
  const { collections, counts, locale, toggleLocale, L } = useHomeData();

  const services = [
    {
      n: '01',
      href: '/housing',
      image: HOME_IMAGES.room,
      alt: L('أوضة فاضية بنور النهار على الأرض الخشب', 'An empty room with daylight across a wooden floor'),
      title: L('سكن قريب من الجامعة', 'A flat near campus'),
      line: L(
        'أوضة أو شقة، بصور حقيقية وسعر واضح، وصاحب العقار بيتكلم معاك بعد الطلب.',
        'A room or a flat, with real photos, a clear rent, and the owner speaking to you once you ask.',
      ),
      count: counts ? L(`${counts.housing} عقار منشور`, `${counts.housing} published`) : null,
    },
    {
      n: '02',
      href: '/transport',
      image: HOME_IMAGES.road,
      alt: L('طريق فاضي في نور النهار', 'An empty road in daylight'),
      title: L('مقعد في رحلة', 'A seat on a ride'),
      line: L(
        'رحلات بين طنطا والجامعة والمدن اللي حواليها، وسعر المقعد قبل ما تحجز.',
        'Rides between Tanta, the university and the towns around it, with the seat price before you book.',
      ),
      count: counts ? L(`${counts.rides} رحلة منشورة`, `${counts.rides} published`) : null,
    },
    {
      n: '03',
      href: '/offers',
      image: HOME_IMAGES.food,
      alt: L('طبق أكل على سطح رمادي', 'A plate of food on a plain grey surface'),
      title: L('عروض المطاعم', 'Restaurant offers'),
      line: L(
        'خصومات من مطاعم موثّقة، للاستلام أو التوصيل، والسعر مثبت في الطلب.',
        'Discounts from verified kitchens, for pickup or delivery, with the price fixed on the order.',
      ),
      count: counts ? L(`${counts.offers} عرض متاح`, `${counts.offers} live`) : null,
    },
  ];

  const figures = [
    { value: counts?.housing ?? 0, label: L('عقار منشور', 'properties published') },
    { value: counts?.rides ?? 0, label: L('رحلة منشورة', 'rides published') },
    { value: counts?.offers ?? 0, label: L('عرض متاح', 'offers live') },
    { value: counts?.study ?? 0, label: L('مكان مذاكرة', 'study spots') },
  ];

  return (
    <div className="ed" ref={root}>
      <header className="ed__bar">
        <Link className="ed__mark" to="/">
          {L('سهل', 'SAHL')}
        </Link>
        <nav className="ed__links" aria-label={L('أقسام الموقع', 'Sections')}>
          <Link to="/housing">{L('السكن', 'Housing')}</Link>
          <Link to="/transport">{L('الرحلات', 'Rides')}</Link>
          <Link to="/study-spots">{L('المذاكرة', 'Study spots')}</Link>
          <Link to="/offers">{L('العروض', 'Offers')}</Link>
        </nav>
        <div className="ed__side">
          <button type="button" className="ed__lang" onClick={toggleLocale}>
            {locale === 'ar' ? 'EN' : 'AR'}
          </button>
          <Link to="/login">{L('دخول', 'Sign in')}</Link>
        </div>
      </header>

      <section className="ed__hero">
        <div className="ed__heroimg" data-parallax="0.05">
          <img src={HOME_IMAGES.light} alt={L('شباك بنور الشمس على حيطة فاضية', 'A window with sunlight across an empty wall')} />
        </div>
        <div className="ed__herotype">
          <p className="ed__kicker">{L('طنطا · جامعة طنطا', 'Tanta · Tanta University')}</p>
          <h1 className="ed__headline" data-reveal>
            {L('مشوارك، سكنك،', 'Your ride, your room,')}
            <br />
            {L('وأكلك.', 'your food.')}
          </h1>
        </div>
        <div className="ed__herobottom">
          <p className="ed__standfirst" data-reveal style={{ ['--d' as string]: '90ms' }}>
            {L(
              'منصة طلاب طنطا: مقعد في رحلة، أوضة قريبة من الجامعة، وأكل بسعر الطلبة. السعر بيظهر قبل الطلب، وصاحب الخدمة لازم يكون موثّق.',
              'For Tanta’s students: a seat on a ride, a room near campus, and food at student prices. The price shows before you ask, and every provider has to be verified.',
            )}
          </p>
          <Link className="ed__cta" to="/register" data-reveal style={{ ['--d' as string]: '160ms' }}>
            {L('ابدأ بحساب', 'Start an account')}
          </Link>
        </div>
      </section>

      <section className="ed__strip" aria-label={L('أرقام من الجداول', 'Figures from the tables')}>
        {figures.map((figure) => (
          <div className="ed__figure" key={figure.label}>
            <b data-count data-to={String(figure.value)}>
              {figure.value}
            </b>
            <span>{figure.label}</span>
          </div>
        ))}
      </section>

      {services.map((service) => (
        <section className="ed__service" key={service.n} aria-label={service.title}>
          <div className="ed__serviceimg" data-parallax="0.04">
            <img src={service.image} alt={service.alt} loading="lazy" />
          </div>
          <div className="ed__servicetype" data-reveal>
            <span className="ed__servicenum">{service.n}</span>
            <h2>{service.title}</h2>
            <p>{service.line}</p>
            <p className="ed__servicefoot">
              {service.count ? <span>{service.count}</span> : null}
              <Link to={service.href}>{L('افتح القسم', 'Open the section')}</Link>
            </p>
          </div>
        </section>
      ))}

      <section className="ed__plate">
        <div className="ed__plateimg" data-parallax="0.06">
          <img src={HOME_IMAGES.desk} alt={L('مكتب خشب جنب شباك بنور طبيعي', 'A wooden desk by a window with natural light')} loading="lazy" />
        </div>
        <p className="ed__plateline" data-reveal>
          {L(
            'المكان اللي بتذاكر فيه بيفرق، زي السعر اللي بتدفعه بالظبط.',
            'The place you study in makes a difference, and so does the price you actually pay.',
          )}
        </p>
      </section>

      <section className="ed__quote" aria-label={L('مبدأ المنصة', 'The platform’s rule')}>
        <p className="ed__quotemark" aria-hidden="true">
          ”
        </p>
        <blockquote data-reveal>
          {L(
            'مفيش وسيط بياخد فلوس على كل خطوة، ومفيش سعر بيتغير بعد ما تطلب.',
            'No middleman taking a cut at every step, and no price that moves after you ask.',
          )}
        </blockquote>
        <p className="ed__quoteby">{L('— قواعد سهل', '— the SAHL rules')}</p>
      </section>

      <section className="ed__steps" aria-label={L('الخطوات', 'The steps')}>
        <p className="ed__kicker">{L('الخطوات', 'The steps')}</p>
        <ol>
          <li data-reveal>
            <span>01</span>
            <h3>{L('حساب وكارنيه', 'An account and a student card')}</h3>
            <p>{L('بتسجل ببياناتك وبريدك، وبتأكد رقمك. من غير رسوم.', 'You register with your details and email, then confirm your number. No fees.')}</p>
          </li>
          <li data-reveal style={{ ['--d' as string]: '80ms' }}>
            <span>02</span>
            <h3>{L('تختار وتطلب', 'You choose and ask')}</h3>
            <p>{L('مقعد أو أوضة أو عرض. السعر بيظهر قبل الطلب.', 'A seat, a room or an offer. The price shows before you ask.')}</p>
          </li>
          <li data-reveal style={{ ['--d' as string]: '160ms' }}>
            <span>03</span>
            <h3>{L('بيوصلك رد', 'You get an answer')}</h3>
            <p>{L('كل طلب له حالة، وكل رد بيتسجل.', 'Every request has a state, and every answer is recorded.')}</p>
          </li>
        </ol>
      </section>

      <section className="ed__proof" aria-label={L('اللي منشور النهاردة', 'What is published today')}>
        <div className="ed__proofhead">
          <p className="ed__kicker">{L('من الجداول', 'From the tables')}</p>
          <h2 data-reveal>{L('اللي منشور النهاردة', 'What is published today')}</h2>
          <p className="ed__proofnote">
            {L(
              'الصفوف اللي تحت اتسجلت للتجربة على قاعدة البيانات أثناء التجهيز، مش حجوزات حقيقية.',
              'The rows below were recorded as test data on the database while the platform is being built. They are not real bookings.',
            )}
          </p>
        </div>
        <div className="ed__prooflist">
          <p className="ed__prooflabel">{L('سكن', 'Housing')}</p>
          {collections && collections.properties.length > 0 ? (
            collections.properties.slice(0, 3).map((property) => (
              <p className="ed__proofrow" key={property.id}>
                <span>{property.title}</span>
                <span className="ed__proofnum">{formatMoney(property.monthlyRent, locale)}</span>
              </p>
            ))
          ) : (
            <p className="ed__proofrow ed__proofrow--empty">{L('مفيش وحدات منشورة دلوقتي.', 'Nothing published right now.')}</p>
          )}
          <p className="ed__prooflabel">{L('رحلات', 'Rides')}</p>
          {collections && collections.trips.length > 0 ? (
            collections.trips.slice(0, 3).map((trip) => (
              <p className="ed__proofrow" key={trip.id}>
                <span>
                  {trip.originLabel} ← {trip.destinationLabel}
                </span>
                <span className="ed__proofnum">{formatMoney(trip.seatPrice, locale)}</span>
              </p>
            ))
          ) : (
            <p className="ed__proofrow ed__proofrow--empty">{L('مفيش رحلات منشورة دلوقتي.', 'Nothing published right now.')}</p>
          )}
        </div>
      </section>

      <section className="ed__close">
        <h2 data-reveal>{L('ابدأ من حساب واحد', 'Start from one account')}</h2>
        <p data-reveal style={{ ['--d' as string]: '80ms' }}>
          {L('بتسجل مرة، وبتستخدمه في السكن والرحلات والعروض.', 'Register once, and use it for housing, rides and offers.')}
        </p>
        <Link className="ed__cta ed__cta--light" to="/register" data-reveal style={{ ['--d' as string]: '140ms' }}>
          {L('ابدأ بحساب', 'Start an account')}
        </Link>
      </section>

      <footer className="ed__foot">
        <div>
          <p className="ed__mark">{L('سهل', 'SAHL')}</p>
          <p>{L('منصة طلاب طنطا.', 'The platform for Tanta’s students.')}</p>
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
      </footer>
    </div>
  );
}
