import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { usePublicHome } from './usePublicHome';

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
    image: '/img/home/flat.jpg',
    title: ['سكن قريب من الجامعة', 'A flat near campus'],
    line: ['أوضة أو شقة، بصور حقيقية وسعر واضح، والتواصل مع صاحب العقار بعد الطلب.', 'A room or a flat, with real photos and a clear rent, and the owner’s contact after you ask.'],
    alt: ['غرفة معيشة مفروشة بنافذة كبيرة', 'A furnished living room with a large window'],
  },
  {
    key: 'transport',
    href: '/transport',
    image: '/img/home/road.jpg',
    title: ['مقعد في رحلة', 'A seat on a ride'],
    line: ['رحلات بين طنطا والجامعة والمدن اللي حواليها، بسعر المقعد قبل ما تحجز.', 'Rides between Tanta, the university and the towns around it, with the seat price before you book.'],
    alt: ['شارع في الإسكندرية بتاكسي ماشي ودكاكين مضيئة', 'An Alexandria street with a moving taxi and lit shopfronts'],
  },
  {
    key: 'offers',
    href: '/offers',
    image: '/img/home/offers-cafe.jpg',
    title: ['عروض المطاعم', 'Restaurant offers'],
    line: ['خصومات من مطاعم موثّقة، للاستلام أو التوصيل، والسعر مثبت في الطلب.', 'Discounts from verified kitchens, for pickup or delivery, with the price fixed on the order.'],
    alt: ['قهوة في الحسين بفوانيس وحجر دافي', 'A café front in old Cairo with lanterns and warm stone'],
  },
];

/** Editorial photographs of the country around the students. Credited in the footer. */
const LIFE: Array<{ image: string; caption: Copy }> = [
  { image: '/img/home/life-street.jpg', caption: ['غروب على القاهرة', 'Sunset over Cairo'] },
  { image: '/img/home/life-tea.jpg', caption: ['شاي على النار', 'Tea on the fire'] },
  { image: '/img/home/life-nile.jpg', caption: ['النيل', 'The Nile'] },
  { image: '/img/home/life-oldcity.jpg', caption: ['حارة قديمة', 'An old quarter'] },
  { image: '/img/home/life-minaret.jpg', caption: ['قبة ومنارة', 'Domes and minarets'] },
  { image: '/img/home/life-alley.jpg', caption: ['حارة هادية', 'A quiet alley'] },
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
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      node.dataset.motion = 'reduced';
      return;
    }
    node.dataset.motion = 'full';

    const items = [...node.querySelectorAll<HTMLElement>('[data-reveal]')];
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) entry.target.classList.add('is-in');
        }
      },
      { rootMargin: '0px 0px -12% 0px', threshold: 0.12 },
    );
    items.forEach((item) => {
      const box = item.getBoundingClientRect();
      if (box.top < window.innerHeight * 1.1) item.classList.add('is-in');
      else observer.observe(item);
    });

    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const y = window.scrollY;
        node.dataset.nav = y > 48 ? 'solid' : 'clear';
        const hero = node.querySelector<HTMLElement>('.hp__heroimg');
        const words = node.querySelector<HTMLElement>('.hp__heroinner');
        if (hero && y < window.innerHeight * 1.4) hero.style.transform = `translate3d(0, ${y * 0.28}px, 0)`;
        if (words && y < window.innerHeight) {
          words.style.transform = `translate3d(0, ${y * -0.12}px, 0)`;
          words.style.opacity = String(Math.max(0, 1 - y / (window.innerHeight * 0.75)));
        }
      });
    };
    node.dataset.nav = 'clear';
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return root;
}

/** The strip keeps moving on its own, and stops under a finger or a cursor. */
function useMarqueePause() {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer = 0;
    const hold = () => {
      el.dataset.paused = 'true';
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        el.dataset.paused = 'false';
      }, 3200);
    };
    el.addEventListener('pointerdown', hold, { passive: true });
    el.addEventListener('touchstart', hold, { passive: true });
    el.addEventListener('focusin', hold);
    return () => {
      el.removeEventListener('pointerdown', hold);
      el.removeEventListener('touchstart', hold);
      el.removeEventListener('focusin', hold);
      window.clearTimeout(timer);
    };
  }, []);
  return ref;
}

export function HomePage() {
  const { locale, toggleLocale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const root = useScene();
  const marquee = useMarqueePause();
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
        <div
          className="hp__heroimg"
          role="img"
          aria-label={L('شارع في طنطا بزينة معلقة وعربيات وطلاب ماشيين', 'A street in Tanta with hanging decorations, cars and students walking')}
        >
          <img src="/img/home/hero-dusk.jpg" alt="" loading="eager" fetchPriority="high" />
        </div>
        <div className="hp__heroscrim" aria-hidden="true" />
        <div className="hp__heroinner">
          <p className="hp__eyebrow">{L('طنطا · جامعة طنطا', 'Tanta · Tanta University')}</p>
          <h1 className="hp__title">
            {L('مشوارك، سكنك، وأكلك.', 'Your ride, your room, your food.')}
          </h1>
          <p className="hp__sub">
            {L(
              'منصة طلاب طنطا: مقعد في رحلة، أوضة قريبة من الجامعة، وأكل بسعر الطلبة.',
              'For Tanta’s students: a seat on a ride, a room near campus, and food at student prices.',
            )}
          </p>
          <Link className="hp__cta" to="/register">
            {L('ابدأ بحساب', 'Start an account')}
          </Link>
        </div>
      </section>

      <section className="hp__band" aria-label={L('الخدمات', 'The services')}>
        <div className="hp__bandhead">
          <h2>{L('ثلاث حاجات بيحتاجها كل طالب', 'Three things every student needs')}</h2>
          <p>
            {L(
              'كل حاجة في مكان واحد، ومن غير وسيط بياخد فلوس على كل خطوة.',
              'All in one place, with no middleman taking a cut at every step.',
            )}
          </p>
        </div>
        <div className="hp__arches">
          {PANELS.map((panel, index) => {
            const line = countLine(panel.key);
            return (
              <Link
                key={panel.key}
                to={panel.href}
                className={`hp__arch hp__arch--${panel.key}`}
                data-reveal
                style={{ ['--rate' as string]: String(20 + index * 16) }}
              >
                <img src={panel.image} alt={panel.alt[locale === 'ar' ? 0 : 1]} loading="lazy" />
                <span className="hp__archscrim" aria-hidden="true" />
                <span className="hp__archbody">
                  <span className="hp__archtitle">{panel.title[locale === 'ar' ? 0 : 1]}</span>
                  <span className="hp__archline">{panel.line[locale === 'ar' ? 0 : 1]}</span>
                  {line && <span className="hp__archcount">{line}</span>}
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="hp__widewrap" aria-label={L('الأكل', 'Food')}>
        <div className="hp__bandhead hp__widehead">
          <h2>{L('أكل بخصم الطلبة', 'Food at student prices')}</h2>
          <p>
            {L(
              'عروض من مطاعم موثّقة، للاستلام أو التوصيل، والسعر مثبت في الطلب.',
              'Offers from verified kitchens, for pickup or delivery, with the price fixed on the order.',
            )}
          </p>
        </div>
        <Link className="hp__wide" to={offers.href} data-reveal>
          <img src="/img/home/koshary.jpg" alt={L('طبق كشري بالحمص والبصل المحمر', 'A plate of koshary with chickpeas and fried onion')} loading="lazy" />
          <span className="hp__widescrim" aria-hidden="true" />
          <span className="hp__widebody">
            <span className="hp__wideeyebrow">{L('من مطاعم طنطا', 'From kitchens in Tanta')}</span>
            <span className="hp__wideline">{L('السعر اللي شفته على العرض هو اللي بيثبت في الطلب.', 'The price you saw on the offer is the price fixed on the order.')}</span>
            {countLine('offers') && <span className="hp__widecount">{countLine('offers')}</span>}
          </span>
        </Link>
      </section>

      <section className="hp__life" aria-label={L('صور من مصر', 'Photographs from Egypt')}>
        <div className="hp__lifehead">
          <h2 data-reveal>{L('مصر اللي حوالينا', 'The Egypt around us')}</h2>
          <p data-reveal>
            {L(
              'صور من الشارع المصري، منشورة بترخيص، مش صور من إعلانات حقيقية.',
              'Photographs of Egyptian streets, published under licence. They are not photographs of real listings.',
            )}
          </p>
        </div>
        <div className="hp__marquee" ref={marquee} data-paused="false">
          <div className="hp__track">
            {[0, 1].map((pass) =>
              LIFE.map((item) => (
                <figure className="hp__medal" key={`${pass}-${item.image}`} aria-hidden={pass === 1}>
                  <span className="hp__medalimg">
                    <img src={item.image} alt={pass === 0 ? item.caption[locale === 'ar' ? 0 : 1] : ''} loading="lazy" />
                  </span>
                  <figcaption>{item.caption[locale === 'ar' ? 0 : 1]}</figcaption>
                </figure>
              )),
            )}
          </div>
        </div>
      </section>

      <section className="hp__dark">
        <div className="hp__darkimg" aria-hidden="true">
          <img src="/img/home/campus.jpg" alt="" />
        </div>
        <div className="hp__darkinner" data-reveal>
          <p className="hp__eyebrow hp__eyebrow--dark">{L('أماكن المذاكرة', 'Study spots')}</p>
          <h2 className="hp__darktitle">
            {L('المذاكرة محتاجة مكان، مش بس وقت.', 'Studying needs a place, not just time.')}
          </h2>
          <p className="hp__darksay">
            {L(
              'مكتبات وكافيهات وأماكن هادية قريبة من الجامعة، بالصور والمواعيد والواي فاي، تعرفها قبل ما تروح.',
              'Libraries, quiet cafés and study rooms near the university, with photos, hours and wifi, so you know before you go.',
            )}
          </p>
          <Link className="hp__ctadark" to="/study-spots">
            {L('شوف الأماكن', 'See the places')}
          </Link>
        </div>
      </section>

      <section className="hp__how">
        <h2 data-reveal>{L('إزاي بتبدأ', 'How it starts')}</h2>
        <ol className="hp__steps">
          <li data-reveal style={{ ['--rate' as string]: '16' }}>
            <span className="hp__stepnum">01</span>
            <p className="hp__steptitle">{L('حساب وكارنيه', 'An account and a student card')}</p>
            <p className="hp__stepline">
              {L(
                'بتسجل ببياناتك وبريدك، وبتأكد رقمك. من غير رسوم.',
                'You register with your details and email, and confirm your number. No fees.',
              )}
            </p>
          </li>
          <li data-reveal style={{ ['--rate' as string]: '26' }}>
            <span className="hp__stepnum">02</span>
            <p className="hp__steptitle">{L('تختار وتطلب', 'You choose and ask')}</p>
            <p className="hp__stepline">
              {L(
                'مقعد أو أوضة أو عرض. السعر بيظهر قبل الطلب، وصاحب الخدمة لازم يكون موثّق.',
                'A seat, a room or an offer. The price shows before you ask, and the provider has to be verified.',
              )}
            </p>
          </li>
          <li data-reveal style={{ ['--rate' as string]: '36' }}>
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

      <section className="hp__close">
        <div className="hp__closeimg" aria-hidden="true">
          <img src="/img/home/night.jpg" alt="" />
        </div>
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
