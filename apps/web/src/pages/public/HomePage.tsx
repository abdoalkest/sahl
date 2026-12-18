import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { usePublicHome } from './usePublicHome';
import { formatMoney } from '../../lib/format';

type Copy = readonly [string, string];

const PANELS: Array<{
  key: 'housing' | 'transport' | 'offers';
  href: string;
  image: string;
  title: Copy;
  line: Copy;
  alt: Copy;
}> = [
  {
    key: 'housing',
    href: '/housing',
    image: '/img/home/room-calm.jpg',
    alt: ['أوضة فاضية بنور النهار على الأرض الخشب', 'An empty room with daylight across a wooden floor'],
    title: ['سكن قريب من الجامعة', 'A flat near campus'],
    line: ['أوضة أو شقة، بصور حقيقية وسعر واضح، والتواصل مع صاحب العقار بعد الطلب.', 'A room or a flat, with real photos and a clear rent, and the owner’s contact after you ask.'],
  },
  {
    key: 'transport',
    href: '/transport',
    image: '/img/home/road-calm.jpg',
    alt: ['طريق فاضي وقت الفجر', 'An empty road at dawn'],
    title: ['مقعد في رحلة', 'A seat on a ride'],
    line: ['رحلات بين طنطا والجامعة والمدن اللي حواليها، بسعر المقعد قبل ما تحجز.', 'Rides between Tanta, the university and the towns around it, with the seat price before you book.'],
  },
  {
    key: 'offers',
    href: '/offers',
    image: '/img/home/food-calm.jpg',
    alt: ['طبق فيه أكل على رخام رمادي', 'A plate of food on a plain grey surface'],
    title: ['عروض المطاعم', 'Restaurant offers'],
    line: ['خصومات من مطاعم موثّقة، للاستلام أو التوصيل، والسعر مثبت في الطلب.', 'Discounts from verified kitchens, for pickup or delivery, with the price fixed on the order.'],
  },
];

/**
 * Scroll motion that carries meaning: the hero photograph holds while the words
 * over it leave, and each panel arrives at its own rate. Switched off entirely
 * when the reader asks for reduced motion, and the page is complete without it.
 */
function useScene() {
  const root = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    node.dataset.motion = reduced ? 'reduced' : 'full';

    // Count a real figure up once, the first time it is seen.
    const count = (element: HTMLElement) => {
      if (element.dataset.counted === 'true') return;
      element.dataset.counted = 'true';
      const target = Number(element.dataset.to ?? '0');
      if (reduced || !Number.isFinite(target) || target === 0) {
        element.textContent = String(target);
        return;
      }
      const started = performance.now();
      const step = (now: number) => {
        const progress = Math.min(1, (now - started) / 620);
        element.textContent = String(Math.round(target * (1 - Math.pow(1 - progress, 3))));
        if (progress < 1) window.requestAnimationFrame(step);
      };
      window.requestAnimationFrame(step);
    };

    const items = [...node.querySelectorAll<HTMLElement>('[data-reveal]')];
    const counters = [...node.querySelectorAll<HTMLElement>('[data-count]')];

    // Reveal on position, not on an observer: a section can never stay hidden
    // because the animation never arrived.
    const reveal = () => {
      const limit = window.innerHeight * 0.94;
      for (const item of items) {
        if (item.classList.contains('is-in')) continue;
        if (item.getBoundingClientRect().top < limit) {
          item.classList.add('is-in');
          item.querySelectorAll<HTMLElement>('[data-count]').forEach(count);
          if (item.hasAttribute('data-count')) count(item);
        }
      }
      for (const counter of counters) {
        if (counter.getBoundingClientRect().top < limit) count(counter);
      }
    };
    reveal();

    // A small difference in rate between the words and the photograph.
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const y = window.scrollY;
        node.dataset.nav = y > 8 ? 'solid' : 'clear';
        reveal();
        if (reduced) return;
        node.querySelectorAll<HTMLElement>('[data-parallax]').forEach((element) => {
          const box = element.getBoundingClientRect();
          const offset = (box.top + box.height / 2 - window.innerHeight / 2) / window.innerHeight;
          element.style.transform = `translate3d(0, ${(offset * -14).toFixed(2)}px, 0)`;
        });
      });
    };
    node.dataset.nav = 'clear';
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return root;
}

/** The strip keeps moving on its own, and stops under a finger or a cursor. */
export function HomePage() {
  const { locale, toggleLocale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const root = useScene();
  const offers = PANELS.find((panel) => panel.key === 'offers') as (typeof PANELS)[number];
  const { state: home } = usePublicHome();
  const collections = home.status === 'ready' ? home.data.collections : null;
  const counts = collections
    ? {
        housing: collections.properties.length,
        rides: collections.trips.length,
        offers: collections.offers.length,
        study: collections.studySpots.length,
      }
    : null;

  const countValue = (key: 'housing' | 'transport' | 'offers'): number | null => {
    if (!counts) return null;
    const value = key === 'housing' ? counts.housing : key === 'transport' ? counts.rides : counts.offers;
    return value > 0 ? value : null;
  };

  const countLabel = (key: 'housing' | 'transport' | 'offers'): string => {
    if (key === 'housing') return L('عقار منشور', 'published');
    if (key === 'transport') return L('رحلة منشورة', 'published');
    return L('عرض متاح', 'live');
  };

  const countLine = (key: 'housing' | 'transport' | 'offers'): string | null => {
    if (!counts) return null;
    const value = key === 'housing' ? counts.housing : key === 'transport' ? counts.rides : counts.offers;
    if (value === 0) return null;
    if (key === 'housing') return L(`${value} عقار منشور`, `${value} published`);
    if (key === 'transport') return L(`${value} رحلة منشورة`, `${value} published`);
    return L(`${value} عرض متاح`, `${value} live`);
  };

  return (
    <div className="hp" ref={root}>
      <header className="hp__nav">
        <Link className="hp__mark" to="/">
          {L('سهل', 'SAHL')}
        </Link>
        <nav className="hp__navlinks" aria-label={L('أقسام الموقع', 'Sections')}>
          <Link to="/housing">{L('السكن', 'Housing')}</Link>
          <Link to="/transport">{L('الرحلات', 'Rides')}</Link>
          <Link to="/study-spots">{L('المذاكرة', 'Study spots')}</Link>
          <Link to="/offers">{L('العروض', 'Offers')}</Link>
        </nav>
        <div className="hp__navside">
          <button type="button" className="hp__lang" onClick={toggleLocale}>
            {locale === 'ar' ? 'EN' : 'AR'}
          </button>
          <Link className="hp__signin" to="/login">
            {L('دخول', 'Sign in')}
          </Link>
        </div>
      </header>

      <section className="hp__hero">
        <p className="hp__eyebrow" data-reveal>
          {L('طنطا · جامعة طنطا', 'Tanta · Tanta University')}
        </p>
        <h1 className="hp__title" data-reveal style={{ ['--d' as string]: '60ms' }}>
          {L('مشوارك، سكنك، وأكلك.', 'Your ride, your room, your food.')}
        </h1>
        <p className="hp__sub" data-reveal style={{ ['--d' as string]: '120ms' }}>
          {L(
            'منصة طلاب طنطا: مقعد في رحلة، أوضة قريبة من الجامعة، وأكل بسعر الطلبة.',
            'For Tanta’s students: a seat on a ride, a room near campus, and food at student prices.',
          )}
        </p>
        <Link className="hp__cta" to="/register" data-reveal style={{ ['--d' as string]: '180ms' }}>
          {L('ابدأ بحساب', 'Start an account')}
        </Link>
      </section>

      <section className="hp__band" aria-label={L('الخدمات', 'The services')}>
        <div className="hp__bandhead">
          <p className="hp__eyebrow">{L('الخدمات', 'The services')}</p>
          <h2>{L('ثلاث حاجات بيحتاجها كل طالب', 'Three things every student needs')}</h2>
          <p>
            {L(
              'كل حاجة في مكان واحد، ومن غير وسيط بياخد فلوس على كل خطوة.',
              'All in one place, with no middleman taking a cut at every step.',
            )}
          </p>
        </div>
        <div className="hp__services">
          {PANELS.map((panel, index) => {
            const value = countValue(panel.key);
            return (
              <Link
                key={panel.key}
                to={panel.href}
                className="hp__service"
                data-reveal
                style={{ ['--d' as string]: `${index * 70}ms` }}
              >
                <img src={panel.image} alt={panel.alt[locale === 'ar' ? 0 : 1]} loading="lazy" />
                <p className="hp__rowcount">
                  {value !== null ? (
                    <>
                      <span data-count data-to={String(value)}>
                        {value}
                      </span>{' '}
                      {countLabel(panel.key)}
                    </>
                  ) : (
                    L('لسه مفيش منشور', 'Nothing published yet')
                  )}
                </p>
                <p className="hp__servicetitle">{panel.title[locale === 'ar' ? 0 : 1]}</p>
                <p className="hp__rowline">{panel.line[locale === 'ar' ? 0 : 1]}</p>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="hp__plate" aria-label={L('المكان', 'The place')}>
        <img
          src="/img/home/arch-calm.jpg"
          alt={L('أوضة فاضية بنور الشمس على الحيطة', 'An empty room with sunlight across the wall')}
          loading="lazy"
        />
        <p className="hp__plateline">
          {L(
            'المكان اللي بتذاكر فيه بيفرق، زي السعر اللي بتدفعه بالظبط.',
            'The place you study in makes a difference, and so does the price you actually pay.',
          )}
        </p>
      </section>

      <section className="hp__how">
        <p className="hp__eyebrow">{L('الخطوات', 'The steps')}</p>
        <h2>{L('إزاي بتبدأ', 'How it starts')}</h2>
        <ol className="hp__steps">
          <li data-reveal>
            <span className="hp__stepnum">01</span>
            <p className="hp__steptitle">{L('حساب وكارنيه', 'An account and a student card')}</p>
            <p className="hp__stepline">
              {L(
                'بتسجل ببياناتك وبريدك، وبتأكد رقمك. من غير رسوم.',
                'You register with your details and email, and confirm your number. No fees.',
              )}
            </p>
          </li>
          <li data-reveal style={{ ['--d' as string]: '70ms' }}>
            <span className="hp__stepnum">02</span>
            <p className="hp__steptitle">{L('تختار وتطلب', 'You choose and ask')}</p>
            <p className="hp__stepline">
              {L(
                'مقعد أو أوضة أو عرض. السعر بيظهر قبل الطلب، وصاحب الخدمة لازم يكون موثّق.',
                'A seat, a room or an offer. The price shows before you ask, and the provider has to be verified.',
              )}
            </p>
          </li>
          <li data-reveal style={{ ['--d' as string]: '140ms' }}>
            <span className="hp__stepnum">03</span>
            <p className="hp__steptitle">{L('بيوصلك رد', 'You get an answer')}</p>
            <p className="hp__stepline">
              {L(
                'كل طلب له حالة، وكل رد بيتسجل. مفيش حاجة بتتغير من غير ما تعرف.',
                'Every request has a state, and every answer is recorded. Nothing changes without you knowing.',
              )}
            </p>
          </li>
        </ol>
      </section>

      <section className="hp__band" aria-label={L('من المنصة', 'From the product')}>
        <div className="hp__bandhead">
          <p className="hp__eyebrow">{L('من المنصة', 'From the product')}</p>
          <h2>{L('اللي منشور النهاردة', 'What is published today')}</h2>
          <p>
            {L(
              'أرقام وأسعار من الجداول مباشرة، مش أمثلة.',
              'Numbers and prices read straight from the tables, not examples.',
            )}
          </p>
          <p className="hp__figcap">
            {L(
              'الصفوف اللي تحت اتسجلت للتجربة على قاعدة البيانات أثناء التجهيز، مش حجوزات حقيقية.',
              'The rows below were recorded as test data on the database while the platform is being built. They are not real bookings.',
            )}
          </p>
        </div>
        <div className="hp__proof">
          <div className="hp__proofcol">
            <p className="hp__eyebrow">{L('سكن', 'Housing')}</p>
            {collections && collections.properties.length > 0 ? (
              collections.properties.slice(0, 3).map((property) => (
                <p className="hp__proofline" key={property.id}>
                  <span>{property.title}</span>
                  <span className="hp__proofnum">{formatMoney(property.monthlyRent, locale)}</span>
                </p>
              ))
            ) : (
              <p className="hp__proofline hp__proofline--empty">{L('مفيش وحدات منشورة دلوقتي.', 'Nothing published right now.')}</p>
            )}
          </div>
          <div className="hp__proofcol">
            <p className="hp__eyebrow">{L('رحلات', 'Rides')}</p>
            {collections && collections.trips.length > 0 ? (
              collections.trips.slice(0, 3).map((trip) => (
                <p className="hp__proofline" key={trip.id}>
                  <span>
                    {trip.originLabel} — {trip.destinationLabel}
                  </span>
                  <span className="hp__proofnum">{formatMoney(trip.seatPrice, locale)}</span>
                </p>
              ))
            ) : (
              <p className="hp__proofline hp__proofline--empty">{L('مفيش رحلات منشورة دلوقتي.', 'Nothing published right now.')}</p>
            )}
          </div>
          <div className="hp__proofcol">
            <p className="hp__eyebrow">{L('عروض', 'Offers')}</p>
            {collections && collections.offers.length > 0 ? (
              collections.offers.slice(0, 3).map((offer) => (
                <p className="hp__proofline" key={offer.id}>
                  <span>{offer.title}</span>
                  <span className="hp__proofnum">{formatMoney(offer.price, locale)}</span>
                </p>
              ))
            ) : (
              <p className="hp__proofline hp__proofline--empty">{L('مفيش عروض منشورة دلوقتي.', 'Nothing published right now.')}</p>
            )}
          </div>
        </div>
      </section>

      <section className="hp__band" aria-label={L('الثقة', 'Trust')}>
        <div className="hp__bandhead">
          <p className="hp__eyebrow">{L('قبل ما تطلب', 'Before you ask')}</p>
          <h2>{L('إزاي الفلوس والحساب ماشيين', 'How money and accounts work')}</h2>
        </div>
        <div className="hp__rows">
          <div className="hp__row">
            <p className="hp__rowcount">{L('الدفع', 'Payment')}</p>
            <p className="hp__rowline">
              {L(
                'كاش عند الاستلام أو التسليم. السعر اللي شفته على العرض هو اللي بيثبت في الطلب.',
                'Cash on collection or delivery. The price you saw on the offer is the price fixed on the order.',
              )}
            </p>
          </div>
          <div className="hp__row">
            <p className="hp__rowcount">{L('المقدمين', 'Providers')}</p>
            <p className="hp__rowline">
              {L(
                'السواق وصاحب السكن والمطعم بيقدموا مستنداتهم، والإدارة بتراجعها قبل النشر.',
                'Drivers, owners and kitchens submit their documents, and the admin reviews them before anything is published.',
              )}
            </p>
          </div>
          <div className="hp__row">
            <p className="hp__rowcount">{L('لو حصلت مشكلة', 'If something goes wrong')}</p>
            <p className="hp__rowline">
              {L(
                'كل طلب له حالة وكل رد بيتسجل، وتقدر تفتح شكوى على الطلب نفسه.',
                'Every request has a state and every answer is recorded, and you can open a complaint on the order itself.',
              )}
            </p>
          </div>
        </div>
      </section>

      <section className="hp__close">
        <img
          className="hp__closeimg"
          src="/img/home/desk-calm.jpg"
          alt={L('مكتب جانب شباك بنور هادي', 'A desk beside a window in soft light')}
          loading="eager"
        />
        <div className="hp__closeinner" data-reveal>
          <h2>{L('ابدأ من هنا', 'Start here')}</h2>
          <p>
            {L(
              'حساب واحد للرحلات والسكن والعروض، وكل حاجة تحت اسمك.',
              'One account for rides, housing and offers, and everything under your name.',
            )}
          </p>
          <div className="hp__closeactions">
            <Link className="hp__cta" to="/register">
              {L('اعمل حساب', 'Create an account')}
            </Link>
            <Link className="hp__ghost" to="/login">
              {L('عندي حساب', 'I have an account')}
            </Link>
          </div>
        </div>
      </section>

      <footer className="hp__foot">
        <div className="hp__footbrand">
          <p className="hp__mark">{L('سهل', 'SAHL')}</p>
          <p>{L('منصة خدمات طلاب طنطا.', 'Services for Tanta’s students.')}</p>
        </div>
        <div className="hp__footcol">
          <p className="hp__foothead">{L('الخدمات', 'Services')}</p>
          <Link to="/housing">{L('السكن', 'Housing')}</Link>
          <Link to="/transport">{L('الرحلات', 'Rides')}</Link>
          <Link to="/study-spots">{L('أماكن المذاكرة', 'Study spots')}</Link>
          <Link to="/offers">{L('العروض', 'Offers')}</Link>
        </div>
        <div className="hp__footcol">
          <p className="hp__foothead">{L('الحساب', 'Account')}</p>
          <Link to="/register">{L('حساب جديد', 'New account')}</Link>
          <Link to="/login">{L('دخول', 'Sign in')}</Link>
          <Link to="/dashboard/student">{L('لوحتي', 'My page')}</Link>
        </div>
        <div className="hp__footcol">
          <p className="hp__foothead">{L('عن الموقع', 'About')}</p>
          <Link to="/about">{L('مين إحنا', 'Who we are')}</Link>
          <Link to="/privacy">{L('الخصوصية', 'Privacy')}</Link>
          <Link to="/terms">{L('الشروط', 'Terms')}</Link>
        </div>
        <p className="hp__credits">
          {L(
            'الصور من Unsplash وPexels بتراخيصهم المجانية، والخطوط Alexandria وIBM Plex Sans Arabic وInter بترخيص OFL. الصور مش صور من إعلانات حقيقية.',
            'Photographs from Unsplash and Pexels under their free licences. Type set in Alexandria, IBM Plex Sans Arabic and Inter, all under the OFL. The photographs are not photographs of real listings.',
          )}
        </p>
      </footer>
    </div>
  );
}
