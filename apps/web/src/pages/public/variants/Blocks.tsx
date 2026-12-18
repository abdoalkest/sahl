import { Link } from 'react-router-dom';
import { formatMoney } from '../../../lib/format';
import { useSceneMotion } from './motion';
import { HOME_IMAGES, useHomeData } from './useHomeData';
import '../../../styles/blocks.css';

/** Direction 2: bold blocks. Flat colour fields, real weight, offset grid. */
export function BlocksHome() {
  const root = useSceneMotion<HTMLDivElement>();
  const { collections, counts, locale, toggleLocale, L } = useHomeData();

  const figures = [
    { value: counts?.housing ?? 0, label: L('عقار منشور', 'properties published') },
    { value: counts?.rides ?? 0, label: L('رحلة منشورة', 'rides published') },
    { value: counts?.offers ?? 0, label: L('عرض متاح', 'offers live') },
    { value: counts?.study ?? 0, label: L('مكان مذاكرة', 'study spots') },
  ];

  return (
    <div className="bl" ref={root}>
      <header className="bl__bar">
        <Link className="bl__mark" to="/">
          {L('سهل', 'SAHL')}
        </Link>
        <nav className="bl__links" aria-label={L('أقسام الموقع', 'Sections')}>
          <Link to="/housing">{L('السكن', 'Housing')}</Link>
          <Link to="/transport">{L('الرحلات', 'Rides')}</Link>
          <Link to="/study-spots">{L('المذاكرة', 'Study spots')}</Link>
          <Link to="/offers">{L('العروض', 'Offers')}</Link>
        </nav>
        <div className="bl__side">
          <button type="button" className="bl__lang" onClick={toggleLocale}>
            {locale === 'ar' ? 'EN' : 'AR'}
          </button>
          <Link className="bl__signin" to="/login">
            {L('دخول', 'Sign in')}
          </Link>
        </div>
      </header>

      <section className="bl__hero">
        <p className="bl__kicker">{L('طنطا · جامعة طنطا', 'Tanta · Tanta University')}</p>
        <h1 data-reveal>
          {L('مشوارك، سكنك،', 'Your ride, your room,')}
          <br />
          <span>{L('وأكلك.', 'your food.')}</span>
        </h1>
        <p className="bl__sub" data-reveal style={{ ['--d' as string]: '80ms' }}>
          {L(
            'منصة طلاب طنطا: مقعد في رحلة، أوضة قريبة من الجامعة، وأكل بسعر الطلبة. السعر بيظهر قبل الطلب، وصاحب الخدمة لازم يكون موثّق.',
            'For Tanta’s students: a seat on a ride, a room near campus, and food at student prices. The price shows before you ask, and every provider has to be verified.',
          )}
        </p>
        <div className="bl__heroact" data-reveal style={{ ['--d' as string]: '150ms' }}>
          <Link className="bl__cta" to="/register">
            {L('ابدأ بحساب', 'Start an account')}
          </Link>
          <Link className="bl__ghost" to="/services">
            {L('شوف الخدمات', 'See the services')}
          </Link>
        </div>
        <div className="bl__heronums" aria-label={L('أرقام من الجداول', 'Figures from the tables')}>
          {figures.slice(0, 3).map((figure) => (
            <div key={figure.label}>
              <b data-count data-to={String(figure.value)}>
                {figure.value}
              </b>
              <span>{figure.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="bl__board" aria-label={L('النهاردة على سهل', 'Today on SAHL')}>
        <p className="bl__boardlabel">{L('النهاردة على سهل', 'Today on SAHL')}</p>
        <div className="bl__boardrows">
          <Link to="/housing">
            <span className="bl__boardnum">{counts?.housing ?? 0}</span>
            <span className="bl__boardname">{L('عقار منشور', 'properties published')}</span>
            <span className="bl__boardarrow" aria-hidden="true">
              ←
            </span>
          </Link>
          <Link to="/transport">
            <span className="bl__boardnum">{counts?.rides ?? 0}</span>
            <span className="bl__boardname">{L('رحلة منشورة', 'rides published')}</span>
            <span className="bl__boardarrow" aria-hidden="true">
              ←
            </span>
          </Link>
          <Link to="/offers">
            <span className="bl__boardnum">{counts?.offers ?? 0}</span>
            <span className="bl__boardname">{L('عرض متاح', 'offers live')}</span>
            <span className="bl__boardarrow" aria-hidden="true">
              ←
            </span>
          </Link>
        </div>
      </section>

      <section className="bl__grid" aria-label={L('الخدمات', 'The services')}>
        <article className="bl__card bl__card--photo bl__card--wide" data-reveal>
          <div className="bl__cardimg">
            <img src={HOME_IMAGES.room} alt={L('أوضة فاضية بنور النهار', 'An empty room in daylight')} loading="lazy" />
          </div>
          <h2>{L('سكن قريب من الجامعة', 'A flat near campus')}</h2>
          <p>
            {L(
              'أوضة أو شقة، بصور حقيقية وسعر واضح، وصاحب العقار بيتكلم معاك بعد الطلب.',
              'A room or a flat, with real photos, a clear rent, and the owner speaking to you once you ask.',
            )}
          </p>
          <Link className="bl__cardlink" to="/housing">
            {L('افتح السكن', 'Open housing')}
          </Link>
        </article>

        <article className="bl__card bl__card--green" data-reveal style={{ ['--d' as string]: '80ms' }}>
          <span className="bl__cardnum">02</span>
          <h2>{L('مقعد في رحلة', 'A seat on a ride')}</h2>
          <p>
            {L(
              'رحلات بين طنطا والجامعة والمدن اللي حواليها، وسعر المقعد قبل ما تحجز.',
              'Rides between Tanta, the university and the towns around it, with the seat price before you book.',
            )}
          </p>
          <Link className="bl__cardlink bl__cardlink--light" to="/transport">
            {L('افتح الرحلات', 'Open rides')}
          </Link>
        </article>

        <article className="bl__card bl__card--photo" data-reveal>
          <div className="bl__cardimg">
            <img src={HOME_IMAGES.food} alt={L('طبق أكل على سطح رمادي', 'A plate of food on a grey surface')} loading="lazy" />
          </div>
          <h2>{L('عروض المطاعم', 'Restaurant offers')}</h2>
          <p>
            {L(
              'خصومات من مطاعم موثّقة، للاستلام أو التوصيل، والسعر مثبت في الطلب.',
              'Discounts from verified kitchens, for pickup or delivery, with the price fixed on the order.',
            )}
          </p>
          <Link className="bl__cardlink" to="/offers">
            {L('افتح العروض', 'Open offers')}
          </Link>
        </article>

        <article className="bl__card bl__card--statement" data-reveal style={{ ['--d' as string]: '80ms' }}>
          <p className="bl__statement">
            {L('مفيش وسيط بياخد فلوس على كل خطوة.', 'No middleman taking a cut at every step.')}
          </p>
          <p className="bl__statementsub">
            {L(
              'كل سعر بيظهر قبل الطلب ويثبت عليه، وكل صاحب خدمة لازم يكون موثّق قبل ما ينشر.',
              'Every price shows before you ask and stays there, and every provider is verified before publishing.',
            )}
          </p>
          <Link className="bl__cardlink" to="/about">
            {L('قواعد سهل', 'The SAHL rules')}
          </Link>
        </article>
      </section>

      <section className="bl__band" aria-label={L('المنصة في أرقام', 'The platform in numbers')}>
        <p className="bl__bandlabel">{L('المنصة في أرقام', 'The platform in numbers')}</p>
        <div className="bl__bandgrid">
          {figures.map((figure) => (
            <div key={figure.label}>
              <b data-count data-to={String(figure.value)}>
                {figure.value}
              </b>
              <span>{figure.label}</span>
            </div>
          ))}
        </div>
        <p className="bl__bandnote">
          {L('من الجداول مباشرة.', 'Read straight from the tables.')}
        </p>
      </section>

      <section className="bl__split">
        <div className="bl__splitimg" data-parallax="0.05">
          <img src={HOME_IMAGES.desk} alt={L('مكتب خشب جنب شباك بنور طبيعي', 'A wooden desk by a window')} loading="lazy" />
        </div>
        <div className="bl__splittype" data-reveal>
          <h2>
            {L('المكان اللي بتذاكر فيه', 'The place you study in')}
            <br />
            <span>{L('بيفرق.', 'makes a difference.')}</span>
          </h2>
          <p>
            {L(
              'ومكان المذاكرة في سهل بيتعرض بالصور والمواعيد والسعر، من غير ما تحتاج تسأل حد.',
              'Study spots on SAHL are listed with photos, hours and a price, without having to ask anyone.',
            )}
          </p>
          <Link className="bl__cardlink" to="/study-spots">
            {L('شوف أماكن المذاكرة', 'See the study spots')}
          </Link>
        </div>
      </section>

      <section className="bl__steps" aria-label={L('الخطوات', 'The steps')}>
        <p className="bl__kicker bl__kicker--dark">{L('الخطوات', 'The steps')}</p>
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

      <section className="bl__proof" aria-label={L('اللي منشور النهاردة', 'What is published today')}>
        <div className="bl__proofhead">
          <h2 data-reveal>{L('اللي منشور النهاردة', 'What is published today')}</h2>
          <p>
            {L(
              'الصفوف اللي تحت اتسجلت للتجربة على قاعدة البيانات أثناء التجهيز، مش حجوزات حقيقية.',
              'The rows below were recorded as test data on the database while the platform is being built. They are not real bookings.',
            )}
          </p>
        </div>
        <div className="bl__proofcols">
          <div>
            <p className="bl__prooflabel">{L('سكن', 'Housing')}</p>
            {collections && collections.properties.length > 0 ? (
              collections.properties.slice(0, 3).map((property) => (
                <p className="bl__proofrow" key={property.id}>
                  <span>{property.title}</span>
                  <span className="bl__proofnum">{formatMoney(property.monthlyRent, locale)}</span>
                </p>
              ))
            ) : (
              <p className="bl__proofrow">{L('مفيش وحدات منشورة دلوقتي.', 'Nothing published right now.')}</p>
            )}
          </div>
          <div>
            <p className="bl__prooflabel">{L('رحلات', 'Rides')}</p>
            {collections && collections.trips.length > 0 ? (
              collections.trips.slice(0, 3).map((trip) => (
                <p className="bl__proofrow" key={trip.id}>
                  <span>
                    {trip.originLabel} ← {trip.destinationLabel}
                  </span>
                  <span className="bl__proofnum">{formatMoney(trip.seatPrice, locale)}</span>
                </p>
              ))
            ) : (
              <p className="bl__proofrow">{L('مفيش رحلات منشورة دلوقتي.', 'Nothing published right now.')}</p>
            )}
          </div>
        </div>
      </section>

      <section className="bl__close">
        <h2 data-reveal>{L('ابدأ من حساب واحد', 'Start from one account')}</h2>
        <p data-reveal style={{ ['--d' as string]: '70ms' }}>
          {L('بتسجل مرة، وبتستخدمه في السكن والرحلات والعروض.', 'Register once, and use it for housing, rides and offers.')}
        </p>
        <Link className="bl__cta" to="/register" data-reveal style={{ ['--d' as string]: '130ms' }}>
          {L('ابدأ بحساب', 'Start an account')}
        </Link>
      </section>

      <footer className="bl__foot">
        <div className="bl__foottop">
          <p className="bl__mark">{L('سهل', 'SAHL')}</p>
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
        </div>
        <p className="bl__footline">{L('منصة طلاب طنطا.', 'The platform for Tanta’s students.')}</p>
      </footer>
    </div>
  );
}
