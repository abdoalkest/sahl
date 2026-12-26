import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useLocale } from '../i18n/LocaleContext';

/**
 * A title and a description for every page.
 *
 * All thirty pages used to carry the same <title> and the same description, so
 * a browser tab, a bookmark or a shared link said nothing about where it led
 * (review, 23 Dec 2026). The map is by route prefix, longest first, and it
 * follows the language being read.
 */

type Entry = { ar: [string, string]; en: [string, string] };

const PAGES: Array<{ match: string; entry: Entry }> = [
  { match: '/housing', entry: { ar: ['السكن الطلابي في طنطا', 'شقق وأوض للطلبة قريبة من جامعة طنطا، بإيجار واضح وصور حقيقية.'], en: ['Student housing in Tanta', 'Flats and rooms for students near Tanta University, with clear rents and real photos.'] } },
  { match: '/transport', entry: { ar: ['المواصلات والرحلات', 'مقاعد على رحلات بين طنطا والجامعة والمدن القريبة، بسعر المقعد قبل الحجز.'], en: ['Rides and transport', 'Seats on trips between Tanta, the university and nearby cities, priced before you book.'] } },
  { match: '/offers', entry: { ar: ['عروض وأكل للطلبة', 'عروض من مطاعم وكافيهات طنطا بأسعار طلبة، مع السعر قبل الطلب.'], en: ['Student offers and food', 'Offers from Tanta restaurants and cafes at student prices, with the price before you order.'] } },
  { match: '/study-spots', entry: { ar: ['أماكن المذاكرة', 'مكتبات ومساحات هادية للمذاكرة في طنطا، بمواعيدها وأسعارها.'], en: ['Study spots', 'Libraries and quiet spaces for studying in Tanta, with their hours and prices.'] } },
  { match: '/cafes', entry: { ar: ['الكافيهات', 'كافيهات طنطا القريبة من الجامعة وأسعارها.'], en: ['Cafes', 'Tanta cafes near the university, with their prices.'] } },
  { match: '/services', entry: { ar: ['الخدمات', 'أربع خدمات لطلبة طنطا: سكن، مواصلات، عروض، ومذاكرة.'], en: ['Services', 'Four services for Tanta students: housing, rides, offers and study spots.'] } },
  { match: '/about', entry: { ar: ['عن سهل', 'سهل منصة طلابية لجامعة طنطا: مين بناها وليه.'], en: ['About SAHL', 'SAHL is a student platform for Tanta University: who built it and why.'] } },
  { match: '/faq', entry: { ar: ['الأسئلة الشائعة', 'التصفح والتوثيق وإزاي كل خدمة بتشتغل.'], en: ['Frequently asked questions', 'Browsing, verification and how each service works.'] } },
  { match: '/contact', entry: { ar: ['كلّمنا', 'ابعت لسهل: سؤال، اقتراح، أو شكوى، وهنرد عليك.'], en: ['Contact us', 'Write to SAHL: a question, a suggestion or a complaint, and we answer.'] } },
  { match: '/privacy', entry: { ar: ['الخصوصية', 'إيه البيانات اللي بنجمعها وإزاي بنحفظها.'], en: ['Privacy', 'What data we collect and how we keep it.'] } },
  { match: '/terms', entry: { ar: ['الشروط', 'شروط استخدام سهل للطلبة ومقدمي الخدمة.'], en: ['Terms', 'The terms for using SAHL as a student or a provider.'] } },
  { match: '/join', entry: { ar: ['انضم كـمقدّم خدمة', 'سجّل نشاطك أو وحدتك أو رحلتك على سهل.'], en: ['Join as a provider', 'List your business, unit or ride on SAHL.'] } },
  { match: '/login', entry: { ar: ['تسجيل الدخول', 'ادخل على حسابك في سهل.'], en: ['Sign in', 'Sign in to your SAHL account.'] } },
  { match: '/register', entry: { ar: ['حساب جديد', 'اعمل حساب على سهل في دقيقة.'], en: ['Create an account', 'Create a SAHL account in a minute.'] } },
  { match: '/verify', entry: { ar: ['توثيق الحساب', 'أكّد بريدك وموبايلك، وارفع مستنداتك لو أنت مقدّم خدمة.'], en: ['Verify your account', 'Confirm your email and phone, and upload your documents as a provider.'] } },
  { match: '/forgot-password', entry: { ar: ['نسيت كلمة السر', 'بنبعت كود لإيميلك وبتختار كلمة سر جديدة.'], en: ['Forgot your password', 'We send a code to your email and you choose a new password.'] } },
  { match: '/assistant', entry: { ar: ['المساعد', 'اسأل عن السكن والعروض والرحلات وأماكن المذاكرة.'], en: ['Assistant', 'Ask about housing, offers, rides and study spots.'] } },
  { match: '/dashboard/admin', entry: { ar: ['لوحة الإدارة', 'الطلبات والتوثيق والأنشطة والأرقام.'], en: ['Admin board', 'Orders, verification, businesses and the figures.'] } },
  { match: '/dashboard/restaurant', entry: { ar: ['لوحة المطعم', 'أوردراتك وعروضك ومبيعاتك.'], en: ['Restaurant dashboard', 'Your orders, offers and sales.'] } },
  { match: '/dashboard/property', entry: { ar: ['لوحة السكن', 'وحداتك وطلبات الحجز.'], en: ['Housing dashboard', 'Your units and booking requests.'] } },
  { match: '/dashboard/driver/rides', entry: { ar: ['كل الرحلات', 'كل رحلة نشرتها، بحالتها وحجوزاتها.'], en: ['All rides', 'Every ride you published, with its status and bookings.'] } },
  { match: '/dashboard/driver', entry: { ar: ['لوحة السائق', 'رحلاتك وحجوزات المقاعد.'], en: ['Driver dashboard', 'Your trips and seat bookings.'] } },
  { match: '/dashboard/student/requests', entry: { ar: ['طلباتي', 'كل طلباتك على سهل: رحلات، سكن، وأوردرات، بحالتها وتاريخها.'], en: ['My requests', 'Everything you asked for on SAHL: rides, housing and orders, with status and date.'] } },
  { match: '/dashboard/student/messages', entry: { ar: ['الرسايل', 'محادثاتك مع السواقين في مكان واحد.'], en: ['Messages', 'Your conversations with drivers in one place.'] } },
  { match: '/dashboard/driver/messages', entry: { ar: ['رسايل السواق', 'أسئلة الطلبة عن رحلاتك وردودك عليها.'], en: ['Driver messages', 'Student questions about your rides, and your answers.'] } },
  { match: '/dashboard/student/reviews', entry: { ar: ['تقييماتي', 'قيّم رحلة أو أوردر خلص، وشوف اللي كتبته.'], en: ['My reviews', 'Review a finished ride or order, and read what you wrote.'] } },
  { match: '/dashboard/student', entry: { ar: ['حسابي', 'يومك على سهل: رحلتك الجاية وطلباتك.'], en: ['My account', 'Your day on SAHL: your next ride and your orders.'] } },
  { match: '/dashboard', entry: { ar: ['لوحتي', 'كل حاجة على حسابك في مكان واحد.'], en: ['My dashboard', 'Everything on your account in one place.'] } },
  { match: '/admin/queue', entry: { ar: ['طابور المراجعة', 'طلبات التوثيق اللي مستنية قرار.'], en: ['Review queue', 'Verification requests waiting for a decision.'] } },
  { match: '/complaints', entry: { ar: ['الشكاوى', 'شكاويك وردودنا عليها.'], en: ['Complaints', 'Your complaints and our answers.'] } },
  { match: '/settings', entry: { ar: ['الإعدادات', 'بياناتك وتفضيلاتك.'], en: ['Settings', 'Your details and preferences.'] } },
  { match: '/notifications', entry: { ar: ['الإشعارات', 'آخر اللي حصل على حسابك.'], en: ['Notifications', 'What happened on your account.'] } },
  { match: '/search', entry: { ar: ['البحث', 'دوّر في السكن والعروض والرحلات وأماكن المذاكرة.'], en: ['Search', 'Search housing, offers, rides and study spots.'] } },
];

const SITE: Entry = {
  ar: ['سهل — خدمات الحياة الجامعية في طنطا', 'سكن طلابي، مواصلات، أماكن مذاكرة، وعروض طلابية لطلبة جامعة طنطا.'],
  en: ['SAHL — student life in Tanta', 'Student housing, rides, study spots and student offers for Tanta University.'],
};

export function PageMeta() {
  const { pathname } = useLocation();
  const { locale } = useLocale();

  useEffect(() => {
    const hit = [...PAGES].sort((a, b) => b.match.length - a.match.length).find((page) => pathname === page.match || pathname.startsWith(`${page.match}/`));
    const [title, description] = (hit?.entry ?? SITE)[locale];
    document.title = title;
    let tag = document.querySelector('meta[name="description"]');
    if (!tag) {
      tag = document.createElement('meta');
      tag.setAttribute('name', 'description');
      document.head.appendChild(tag);
    }
    tag.setAttribute('content', description);

    /* One address per page. The site answers on more than one host name and
       with any query string; a crawler should be told which is the page. */
    let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = `https://sahl-ashen.vercel.app${pathname === '/' ? '/' : pathname.replace(/\/$/, '')}`;

    /* The page says in its own head what it is, in the shape a search engine
       reads: a site, and a list of what it publishes. */
    const structured = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebSite',
          name: locale === 'ar' ? 'سهل' : 'SAHL',
          url: 'https://sahl-ashen.vercel.app/',
          inLanguage: locale === 'ar' ? 'ar' : 'en',
        },
        {
          '@type': 'WebPage',
          name: title,
          description,
          url: canonical.href,
          inLanguage: locale === 'ar' ? 'ar' : 'en',
        },
      ],
    };
    let jsonld = document.getElementById('sahl-jsonld');
    if (!jsonld) {
      jsonld = document.createElement('script');
      jsonld.id = 'sahl-jsonld';
      (jsonld as HTMLScriptElement).type = 'application/ld+json';
      document.head.appendChild(jsonld);
    }
    jsonld.textContent = JSON.stringify(structured);
  }, [pathname, locale]);

  return null;
}
