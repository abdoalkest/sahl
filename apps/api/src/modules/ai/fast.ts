/**
 * The fast path of the assistant.
 *
 * Two things were making the assistant feel slow: every question waited on the
 * model, and the same question was asked of the model again a minute later. This
 * file answers from the platform's own tables first — a few milliseconds — keeps
 * that answer for a minute, and lets the model improve on it inside a short
 * window instead of holding the reply hostage (owner, 22 Dec 2026).
 */
import type { PrismaClient } from '@prisma/client';
import { countCatalog, loadCatalog } from '../public/catalog.js';

export type Service = 'housing' | 'offers' | 'transport' | 'study-spots';

export type FastAnswer = {
  answer: string;
  path: string | null;
  citations: string[];
  items: Array<{ id: string; title: string; price: string | null; area: string | null }>;
  service: Service | null;
};

const INTENTS: Array<{ service: Service; path: string; words: string[] }> = [
  {
    service: 'housing',
    path: '/housing',
    words: ['سكن', 'شقة', 'شققة', 'شقق', 'شقتين', 'أوضة', 'اوضة', 'أوض', 'اوض', 'غرفة', 'غرف', 'إيجار', 'ايجار', 'سكن طلبة', 'housing', 'flat', 'flats', 'apartment', 'apartments', 'room', 'rooms', 'rent'],
  },
  {
    service: 'offers',
    path: '/offers',
    words: ['أكل', 'اكل', 'مطعم', 'مطاعم', 'كافيه', 'كافيهات', 'كافي', 'قهوة', 'عرض', 'عروض', 'خصم', 'كشري', 'فطير', 'عصير', 'حلويات', 'food', 'restaurant', 'restaurants', 'cafe', 'cafes', 'coffee', 'offer', 'offers', 'meal', 'discount'],
  },
  {
    service: 'transport',
    path: '/transport',
    words: ['رحلة', 'رحلات', 'مشوار', 'توصيل', 'مواصلات', 'سواق', 'قاهرة', 'اسكندرية', 'إسكندرية', 'ride', 'rides', 'trip', 'transport', 'cairo', 'alexandria'],
  },
  {
    service: 'study-spots',
    path: '/study-spots',
    words: ['مذاكرة', 'أذاكر', 'اذاكر', 'ذاكر', 'قاعة', 'مكتبة', 'هادي', 'هادئ', 'study', 'library', 'quiet'],
  },
];

/** Every service the question names, not only the first one. "Cafes and study
 *  places near the university" is two searches, and answering with the cafes
 *  alone hid the other half (review, 23 Dec 2026). */
export function pickServices(message: string): Array<{ service: Service; path: string }> {
  const text = normalise(message);
  return INTENTS.filter((intent) => intent.words.some((word) => text.includes(normalise(word)))).map((intent) => ({
    service: intent.service,
    path: intent.path,
  }));
}

/** Arabic and Latin digits mean the same number. */
function digits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/**
 * The price condition in the question, as a range.
 *
 * "رينج 1000" and "تحت 2000" and "أرخص من 2500" are all a ceiling; "من 1000
 * لـ2000" and "between 1000 and 2000" are both ends; "حوالي 1500" is a band
 * around it. A question with a price in it is a filter, and a filter that is
 * not applied is a lie about the results (owner, 23 Dec 2026).
 */
export function parsePriceRange(message: string): { min: number; max: number } | null {
  const text = digits(normalise(message)).replace(/,/g, '');
  const between = text.match(/(?:من|بين|between)\s*(\d{2,6})\s*(?:ل|الى|إلى|و|and|-|to)\s*(\d{2,6})/);
  if (between) {
    const a = Number(between[1]);
    const b = Number(between[2]);
    return { min: Math.min(a, b), max: Math.max(a, b) };
  }
  /* "اوضة بـ 1200" is a price too, written with the ب that means "for". */
  const around = text.match(/(?:حوالي|حوالى|around|about|approx|بـ|ب)\s*(\d{2,6})\s*(?:جنيه|ج\.م|egp)?/);
  if (around) {
    const value = Number(around[1]);
    return { min: Math.round(value * 0.85), max: Math.round(value * 1.15) };
  }
  const ceiling = text.match(/(?:تحت|اقل من|أقل من|ارخص من|أرخص من|في حدود|رينج|range|under|below|less than|max|up to|cheaper than)\s*(\d{2,6})/);
  /* "أقل من 1500" is under 1500, not up to and including it: a flat listed at
     exactly 1500 used to come back as an answer to that question (review,
     25 Dec 2026). */
  if (ceiling) return { min: 0, max: Number(ceiling[1]) - 1 };
  /* "رينج 1000" written the other way round: the number first. */
  const reversed = text.match(/(\d{2,6})\s*(?:جنيه|ج\.م|egp)?\s*(?:رينج|في الرينج)/);
  if (reversed) return { min: 0, max: Number(reversed[1]) };
  return null;
}

const CHEAP = /رخيص|أرخص|ارخص|رخيصة|اقتصادي|cheap|affordable/i;
const STOP = /^(عايز|عاوز|محتاج|ممكن|فيه|في|على|عن|من|ايه|إيه|هو|هي|أنا|انا|لو|سمحت|please|want|need|any|the|a|an)$/i;

/** The language of the answer is the language of the question.
 *
 * A person who types Arabic on an English page is asking in Arabic, and one who
 * types English on the Arabic page is asking in English. The page locale is only
 * a fallback for a message with no letters in it (a price, a date). This lives in
 * one function so the route, the catalogue and the personal answers cannot
 * disagree about it (review, 23 Dec 2026). */
export function langOf(message: string, locale: 'ar' | 'en'): 'ar' | 'en' {
  const arabicLetters = (message.match(/[\u0600-\u06FF]/g) ?? []).length;
  const latinLetters = (message.match(/[A-Za-z]/g) ?? []).length;
  if (arabicLetters > latinLetters) return 'ar';
  if (latinLetters > 0) return 'en';
  return locale;
}

/* Numbers in the answer, in the digits the rest of the site uses. */
function fmt(value: number, ar: boolean): string {
  return new Intl.NumberFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB').format(value);
}

export function normalise(message: string): string {
  return message
    .toLowerCase()
    /* The marks first: a shadda is not a letter, and stripping it later turned
       "أوثّق" into "اوث ق" (owner, 22 Dec 2026). */
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/[ىي]/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function pickService(message: string): { service: Service; path: string } | null {
  const text = normalise(message);
  for (const intent of INTENTS) {
    if (intent.words.some((word) => text.includes(normalise(word)))) {
      return { service: intent.service, path: intent.path };
    }
  }
  return null;
}

/** The words worth searching for, once the filler is gone. */
export function searchTerm(message: string): string {
  const words = normalise(message)
    .split(' ')
    .filter((word) => word.length > 2 && !STOP.test(word) && !/رخيص|ارخص|رخيصه|cheap|affordable/.test(word));
  return words.slice(0, 3).join(' ');
}

const LABEL: Record<Service, { ar: string; en: string }> = {
  housing: { ar: 'السكن', en: 'housing' },
  offers: { ar: 'العروض', en: 'offers' },
  transport: { ar: 'الرحلات', en: 'rides' },
  'study-spots': { ar: 'أماكن المذاكرة', en: 'study places' },
};

/* Questions about a feature, not about a listing. These are answered before the
   service search, because «كارت المذاكرة» names the study service and a search
   for it would look for a place to study instead of explaining the card
   (owner, 25 Dec 2026). */
const TOPIC: Array<{ test: RegExp; path: string; ar: string; en: string }> = [
  {
    /* The study card is the one service with no booking at all: a student asked
       "أحجز مكان مذاكرة؟" and got a booking answer about a screen that has no
       booking on it. */
    /* Written the way normalise() leaves a sentence: ة becomes ه and ى becomes ي. */
    test: /كارت\s*(الخصم|المذاكره|الطالب)|كارت خصم|خصم\s*(المذاكره|الطلبه)|discount card|study card/i,
    path: '/study-spots',
    ar: 'أماكن المذاكرة مفيهاش حجز ولا مقعد محفوظ. من صفحة المكان اضغط «خد كارت الخصم»، هيطلع لك كارت فيه كود ونسبة الخصم و QR — صوّره أو اعرضه من الموبايل عند المحاسبة، والخصم بيتحسب على طول.',
    en: 'Study places have no booking and no held seat. On the place page tap "get the discount card": it gives you a code, the discount and a QR. Show it or scan it at the counter and the discount is applied on the spot.',
  },
  {
    test: /اتواصل|اكلم|رقم\s*(السواق|المطعم|صاحب)|واتساب|whatsapp|اتصل|شات|contact\s*(the|a)?\s*(driver|owner|restaurant)|chat with/i,
    path: '/services',
    ar: 'في كل صفحة تفاصيل فيه صف تواصل: «اطلب على واتساب» بيفتح واتساب برسالة جاهزة فيها اسمك والسعر وتفاصيل الطلب، و«اتصل» بيفتح الاتصال، و«احفظ الرقم» بيضيف الرقم لجهات الاتصال عندك، وشات جوه سهل لو صاحب المكان مش ناشر رقمه.',
    en: 'Every detail page carries a contact row: "order on WhatsApp" opens WhatsApp with the message already written (your name, the price, the order details), "call" dials, "save number" adds the number to your contacts, and the on-site chat reaches a provider who has not published one.',
  },
  {
    test: /الدعم|دعم|شكوي|اشتكي|support|complain|complaint|مشكله في|حد\s*(دخل|فاتح)\s*حسابي/i,
    path: '/contact',
    ar: 'لو محتاج حد من الفريق: ابعت من صفحة «تواصل معنا» واكتب المشكلة ورقم الطلب لو فيه. لو حد دخل حسابك من الدعم، هتلاقي إشعار في حسابك فيه مين وامتى وليه، وتقدر تقفل الجلسة من الشريط الأحمر فوق.',
    en: 'To reach the team, send it from the contact page with the order number if there is one. If support opened your account, a notice in your account says who, when and why, and the red bar at the top closes that session.',
  },
  {
    test: /السعر\s*(ده\s*)?(عالي|غالي)|ليه\s*(السعر\s*)?(غالي|عالي)|اغلي\s*من\s*المعتاد|why.*(expensive|price)/i,
    path: '/services',
    ar: 'لو سعر إعلان أعلى من المعتاد، صفحته بتقول كده وتوضح وسيط السوق لنفس الخط أو نفس المنطقة، وبتقترح بديل أرخص بنفس المواصفات. المقارنة من إعلانات سهل المنشورة نفسها، مش رأي.',
    en: 'When a listing costs more than usual, its page says so, shows the median for the same route or area, and points at a cheaper listing with the same specs. The comparison comes from SAHL\'s own published listings, not an opinion.',
  },
  {
    test: /كوبون|كود\s*(ال)?(خصم|العرض|الخصم)|coupon|promo|discount code/i,
    path: '/offers',
    ar: 'كود الخصم بيتكتب في آخر خطوة قبل تأكيد الطلب، والخصم بيظهر في سطر لوحده في فاتورتك وفي كشف المطعم. الكود بيتحسب على المحل، مش على الطالب.',
    en: 'The discount code goes in the last step before confirming the order; the discount shows on its own line in your receipt and in the restaurant\'s statement. The shop carries the discount, not the student.',
  },
];

const HOW_TO: Array<{ test: RegExp; path: string; ar: string; en: string }> = [
  {
    test: /ازاي\s*(احجز|احجز|حجز)|احجز|حجز|book/i,
    path: '/services',
    ar: 'الحجز محتاج حساب مؤكد بالبريد والموبايل. من صفحة الخدمة اختار اللي يناسبك، وابعت الطلب؛ المكان بيرد عليك، وكل حاجة بتظهر في لوحة حسابك.',
    en: 'Booking needs a confirmed email and mobile. Open the service, pick what fits, and send the request; the provider answers, and everything shows in your dashboard.',
  },
  {
    test: /what services|which services|إيه الخدمات|ايه الخدمات|الخدمات المتاحة|الخدمات اللي|what do you offer/i,
    path: '/services',
    ar: 'سهل فيه أربع خدمات لطلبة طنطا: السكن (شقق وأوض للإيجار)، المواصلات (مقاعد على رحلات)، العروض (أكل وعروض من مطاعم وكافيهات)، وأماكن المذاكرة (مكتبات ومساحات هادية). كل صفحة فيها اللي منشور دلوقتي وأسعاره.',
    en: 'SAHL has four services for Tanta students: housing (flats and rooms to rent), rides (seats on trips), offers (food and deals from restaurants and cafes) and study spots (libraries and quiet spaces). Each page shows what is published now, with prices.',
  },
  {
    test: /توثيق|وثق|verify|verification/i,
    path: '/verify',
    ar: 'التوثيق من صفحة «توثيق الحساب»: بتأكد البريد والموبايل بكود، وأصحاب الخدمات بيرفعوا مستنداتهم وبعد موافقة الإدارة يقدروا ينشروا.',
    en: 'Verification lives on the verification page: confirm email and mobile with a code; providers upload documents and can publish once an admin approves.',
  },
  {
    test: /دفع|فلوس|payment|pay|كاش|cash/i,
    path: '/payment-policy',
    ar: 'الدفع في النسخة دي كاش عند التسليم أو الاستلام، وبيتسجل باسم العملية. مفيش دفع إلكتروني متاح لسه.',
    en: 'Payment in this build is cash on handover, recorded against the order. No online payment is available yet.',
  },
];

export async function answerFromCatalogue(
  prisma: PrismaClient,
  message: string,
  locale: 'ar' | 'en',
): Promise<FastAnswer> {
  const ar = langOf(message, locale) === 'ar';
  /* A question that names a service is answered with that service's rows first:
     "how do I book a ride from the university to the station" is about the rides
     that exist, not about the idea of booking. The platform's own words answer
     the questions that name no service at all (review, 23 Dec 2026). */
  /* "What services do you offer?" contains the word "offer", so a search of the
     offers answered it with food. The platform's own list is the answer. */
  const ASKS_SERVICES = /what services|which services|إيه الخدمات|ايه الخدمات|الخدمات المتاحة|الخدمات اللي|what do you offer/i;
  if (ASKS_SERVICES.test(normalise(message))) {
    /* The entry that lists the four services, not the one about booking that
       happens to point at the same page. */
    const entry = HOW_TO.find((item) => String(item.test).includes('what services'));
    if (entry) return { answer: ar ? entry.ar : entry.en, path: entry.path, citations: [], items: [], service: null };
  }

  /* A feature question wins over the service search even when it names a
     service: the card, the contact row, support, the discount code and the
     price note are explained, not searched. */
  for (const entry of TOPIC) {
    if (entry.test.test(normalise(message))) {
      return { answer: ar ? entry.ar : entry.en, path: entry.path, citations: [], items: [], service: null };
    }
  }

  const namedFirst = pickServices(message);
  if (namedFirst.length === 0) {
    for (const entry of HOW_TO) {
      if (entry.test.test(normalise(message))) {
        return { answer: ar ? entry.ar : entry.en, path: entry.path, citations: [], items: [], service: null };
      }
    }
  }
  const picked = pickService(message);
  if (!picked) {
    return {
      answer: ar
        ? 'أقدر أدور لك في السكن، والعروض، والرحلات، وأماكن المذاكرة، وأقول لك إزاي تحجز أو توثّق حسابك. اكتب مثلاً: «عايز شقة قريبة من الجامعة».'
        : 'I can search housing, offers, rides and study places, and explain booking or verification. Try: "a flat near the university".',
      path: '/services',
      citations: [],
      items: [],
      service: null,
    };
  }

  const named = pickServices(message);
  if (named.length > 1) {
    return answerSeveral(prisma, message, ar, named, locale);
  }

  const cheap = CHEAP.test(message);
  const range = parsePriceRange(message);
  /* "cheap" is not a word in any listing: it is the order of the answer. */
  const term = cheap ? '' : searchTerm(message);
  let items: FastAnswer['items'] = [];
  let matched: number | null = null;
  try {
    /* The words of a sentence are not a phrase a listing carries: "جامعة طنطا
       محطة" matches nothing, while "جامعة" and "محطة" each match a real ride.
       The whole phrase is tried first, then each word on its own, and the word
       that finds the most rows wins (review, 23 Dec 2026). */
    const look = async (q: string) => (await loadCatalog(prisma, picked.service, { page: 1, locale, ...(q ? { q } : {}) } as never)).items ?? [];
    let rows = term ? await look(term) : await look('');
    if (term && rows.length === 0) {
      for (const word of term.split(' ').filter((w) => w.length > 2)) {
        const found = await look(word);
        if (found.length > rows.length) rows = found;
      }
    }
    /* A word that matched nothing is answered with "nothing", not with three
       rows from the whole catalogue: the old widening made the assistant
       answer "we didn't find that ride" with an unrelated flat (review,
       23 Dec 2026). */
    if (range) {
      /* A price condition is a filter on the rows themselves, applied after the
         wider fallback so a word that matched nothing cannot smuggle in a row
         outside the range. */
      rows = rows.filter((row) => {
        const price = Number(row.price);
        return Number.isFinite(price) && price >= range.min && price <= range.max;
      });
    }
    if (cheap) {
      rows = [...rows].sort((a, b) => Number(a.price ?? Infinity) - Number(b.price ?? Infinity));
    }
    items = rows.slice(0, 3).map((row) => ({ id: row.id, title: row.title, price: row.price ?? null, area: row.area ?? null }));
    if (range && rows.length > 0) {
      matched = rows.length;
    }
  } catch {
    items = [];
  }

  const label = LABEL[picked.service][ar ? 'ar' : 'en'];
  /* How many there are in all, not only on this screen: "three of thirty-five"
     is a different sentence from "three" (owner, 23 Dec 2026). */
  let total = items.length;
  try {
    total = await countCatalog(prisma, picked.service);
  } catch {
    total = items.length;
  }
  const shown = items.length;
  const ceiling = range ? fmt(range.max, ar) : '';
  /* "مفيش السكن" is not Arabic: the negative sentence takes the bare noun. */
  const bareLabel = ar ? label.replace(/^ال/, '') : label;
  /* A question, not a search: it asks how or why or what happens if. */
  const asksAQuestion = /[?؟]/.test(message) || /\b(how|why|what|when|where|can|do|does|is)\b/i.test(message) || /(إزاي|ازاي|ليه|ليه\?|امتى|فين|هل|ينفع|ممكن|لو)/.test(message);
  const floor = range && range.min > 0 ? fmt(range.min, ar) : '';
  const answer = range && shown === 0
    ? ar
      ? range.min > 0
        ? `مفيش ${bareLabel} بين ${floor} و${ceiling} جنيه. مش هعرض لك حاجة برّه الرينج على إنها مطابقة — تحب أوسّع الرينج؟`
        : `مفيش ${bareLabel} في رينج ${ceiling} جنيه. مش هعرض لك حاجة برّه الرينج على إنها مطابقة — تحب أوسّع الرينج؟`
      : range.min > 0
        ? `Nothing in ${label} sits between ${floor} and ${ceiling} EGP. I will not show something outside your range as if it matched; shall I widen it?`
        : `Nothing in ${label} sits under ${ceiling} EGP. I will not show something outside your range as if it matched; shall I widen it?`
    : shown
    ? ar
      ? `${fmt(shown, ar)} من ${fmt(total, ar)} في ${label} مطابقين لسؤالك. الأسماء والأسعار اللي تحت من الجداول مباشرة، وتقدر تفتح ${label} كلها من اللينك تحت.`
      : `${fmt(shown, ar)} of ${fmt(total, ar)} in ${label} match what you asked. The names and prices below come straight from the tables, and you can open all of ${label} from the link below.`
    : asksAQuestion
      /* A question that happens to name a service is not always a search:
         "what if my ride is late" found no rides and answered "nothing
         published", which is true and useless. A question with no rows gets the
         place where the answer lives (owner, 25 Dec 2026). */
      ? ar
        ? `السؤال ده مش عن إعلان معيّن، فمش هدور في ${label} وأقولك مفيش نتايج. الإجابة بتاعت السياسة والإلغاء والاسترداد والأمان مكتوبة في «الأسئلة الشائعة» و«سياسة الاسترداد»، ولو محتاج حد من الفريق ابعت من «تواصل معنا».`
        : `That is not a question about a listing, so I will not search ${label} and report nothing. The answer about policy, cancellation, refunds and safety lives in the FAQ and the refund policy; to reach the team, send it from the contact page.`
      : ar
        ? `مفيش ${bareLabel} منشور بالمطابقة دي دلوقتي. مش هخترع لك حاجة؛ جرّب كلمة أوسع أو شوف الصفحة.`
        : `There is nothing published in ${label} that matches that right now. I will not invent one; try a wider word or open the page.`;

  return { answer, path: picked.path, citations: items.map((row) => row.id), items, service: picked.service };
}

/* ---- questions about the asker's own account --------------------------
 * "Where is my order", "how much did I sell", "what is still waiting for
 * approval", "when does it close", "how do I cancel": these are not searches
 * of the catalogue, and answering them with a list of offers was the loudest
 * complaint in the review (owner, 23 Dec 2026). Each one reads the same table
 * the page reads, so the assistant and the page cannot disagree.
 */
export type Viewer = { userId: string | null; role: string | null };

const ASK_ORDER = /(فين|وين|حالة|اخبار|أخبار)\s*(طلب|حجز)|طلبي|طلباتي|حجزي|حجوزاتي|order status|where.{0,12}(my )?orders?|track.{0,10}orders?|my (orders?|bookings?)/i;
const ASK_SALES = /مبيعات|مبيعاتي|كسبت|أرباح|ارباح|إيراد|ايراد|إيراداتي|ايراداتي|دخل|sales|my sales|revenue|earnings|how much did i (sell|make)/i;
const ASK_PENDING = /مستني|مستنية|بانتظار|معلقة|معلّقة|موافقات|طلبات موافقة|pending|approvals?|waiting for approval/i;
/* A bare when-word means the trip, not the closing time, so the words that
   carry the meaning are the opening and closing verbs themselves. */
const ASK_HOURS = /مواعيد|بتفتح|بتقفل|بيفتح|بيقفل|opening hours|closing time|what time|when does .* (close|open)/i;
/* "open" on its own is a verb people use about pages ("open the offers page"),
   so a bare close/open word only means opening hours when a time is asked for. */
const ASK_HOURS_PLAIN = /\b(close|closes|closing|open|opens|opening)\b/i;
const ASK_CANCEL = /ألغي|الغي|إلغاء|الغاء|cancel|refund/i;

const ORDER_WORDS: Record<string, { ar: string; en: string }> = {
  NEW: { ar: 'وصل للمطعم ولسه متقبلش', en: 'sent to the restaurant, not accepted yet' },
  ACCEPTED: { ar: 'اتقبل', en: 'accepted' },
  PREPARING: { ar: 'بيتجهز', en: 'being prepared' },
  READY: { ar: 'جاهز', en: 'ready' },
  OUT_FOR_DELIVERY: { ar: 'في الطريق', en: 'on the way' },
  COMPLETED: { ar: 'اتسلّم وخلص', en: 'delivered' },
  CANCELLED: { ar: 'اتلغى', en: 'cancelled' },
};

const RIDE_WORDS: Record<string, { ar: string; en: string }> = {
  REQUESTED: { ar: 'مستني موافقة السواق', en: 'waiting for the driver to accept' },
  ACCEPTED: { ar: 'اتقبل والسواق جاي', en: 'accepted, the driver is coming' },
  REJECTED: { ar: 'السواق رفضه', en: 'the driver declined it' },
  CANCELLED_BY_STUDENT: { ar: 'اتلغى بطلبك', en: 'cancelled by you' },
  CANCELLED_BY_DRIVER: { ar: 'السواق لغاه', en: 'cancelled by the driver' },
  COMPLETED: { ar: 'خلص', en: 'completed' },
  NO_SHOW: { ar: 'مسجل إنك مجتش', en: 'marked as a no-show' },
};

/* The enum stores SUNDAY…SATURDAY; these two lists are read by index, so the
   order here is the enum's order (a title-case list indexed by an upper-case
   value printed "undefined" seven times, review 23 Dec 2026). */
const DAY_KEYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const DAY_AR = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
const DAY_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function clock(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function money(value: unknown): string {
  return `${new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 }).format(Number(value ?? 0))} EGP`;
}

/** Answers a question about the asker's own account, or null when the question
 *  is not one of those. */
export async function answerPersonal(
  prisma: PrismaClient,
  message: string,
  locale: 'ar' | 'en',
  viewer: Viewer,
): Promise<FastAnswer | null> {
  const ar = langOf(message, locale) === 'ar';

  if (ASK_CANCEL.test(message)) {
    return {
      answer: ar
        ? 'إلغاء الحجز أو الطلب بيتعمل من صفحة «بروفايلي» في لوحة الطالب: تحت كل حجز وكل طلب فيه زرار إلغاء، ولازم تكون داخل بحسابك. مش بنلغي من الشات عشان محتاج تأكيدك على العملية نفسها.'
        : 'Cancelling a booking or an order happens on the student profile page in your dashboard: each booking and each order there has its own cancel button, and you need to be signed in. It is not done from the chat, because the cancellation needs your confirmation on the record itself.',
      path: '/dashboard/student/profile',
      citations: [],
      items: [],
      service: null,
    };
  }

  const asksHours =
    ASK_HOURS.test(message) ||
    (ASK_HOURS_PLAIN.test(message) && /امتى|وقت|ساعة|مواعيد|when|time/i.test(message));
  if (asksHours) {
    /* A named place: look for the longest word that matches a shop or a study
       spot, so "المواعيد" alone does not silently answer about a random cafe. */
    const words = normalise(message).split(/\s+/).filter((word) => word.length >= 3 && !ASK_HOURS.test(word) && !STOP.test(word));
    let place: { name: string; hours: Array<{ day: string; opensMinute: number; closesMinute: number; isClosed: boolean }> } | null = null;
    /* "المكتبة" and "مكتبة" are the same place to a reader, and a name search
       only matches one of them, so both forms are tried. */
    const stems = words.flatMap((word) => (word.startsWith('ال') ? [word, word.slice(2)] : [word]));
    for (const word of stems.slice(0, 8)) {
      const shop = await prisma.restaurant.findFirst({
        where: { OR: [{ name: { contains: word, mode: 'insensitive' } }, { nameEn: { contains: word, mode: 'insensitive' } }] },
        select: { name: true, nameEn: true, openingHours: { select: { day: true, opensMinute: true, closesMinute: true, isClosed: true } } },
      });
      if (shop) {
        place = { name: ar ? shop.name : shop.nameEn ?? shop.name, hours: shop.openingHours };
        break;
      }
      /* A study place has its own hours and no menu, so the same question is
         answered from that table when no shop matches (review, 23 Dec 2026). */
      const spot = await prisma.studySpot.findFirst({
        where: { OR: [{ name: { contains: word, mode: 'insensitive' } }, { nameEn: { contains: word, mode: 'insensitive' } }] },
        select: { name: true, nameEn: true, openingHours: { select: { day: true, opensMinute: true, closesMinute: true, isClosed: true } } },
      });
      if (spot) {
        place = { name: ar ? spot.name : spot.nameEn ?? spot.name, hours: spot.openingHours };
        break;
      }
    }
    if (!place) {
      return {
        answer: ar
          ? 'مفيش مواعيد متسجلة للمكان ده عندنا. المواعيد بتتكتب على صفحة المكان نفسها لو صاحبه سجّلها، ولو مش مكتوبة يبقى مش معانا رقم مؤكد — الأفضل تسأل المكان مباشرة قبل ما تروح.'
          : 'We hold no opening hours for that place. Hours are recorded on the place\'s own page when its owner enters them; if they are not there, we have no confirmed time, so it is worth asking the place directly before you go.',
        path: '/offers',
        citations: [],
        items: [],
        service: null,
      };
    }
    if (place.hours.length === 0) {
      return {
        answer: ar
          ? `${place.name} مسجل عندنا بس من غير مواعيد. مفيش رقم مؤكد أقوله لك، والأفضل تسأل المكان مباشرة.`
          : `${place.name} is listed with us but has no hours recorded, so I have no confirmed time to give you. Asking the place directly is the safe answer.`,
        path: '/offers',
        citations: [],
        items: [],
        service: null,
      };
    }
    const lines = [...place.hours]
      .sort((a, b) => DAY_KEYS.indexOf(a.day) - DAY_KEYS.indexOf(b.day))
      .map((row) => {
        const day = ar ? DAY_AR[DAY_KEYS.indexOf(row.day)] : DAY_EN[DAY_KEYS.indexOf(row.day)];
        return row.isClosed ? `${day}: ${ar ? 'مقفول' : 'closed'}` : `${day}: ${clock(row.opensMinute)}–${clock(row.closesMinute)}`;
      });
    return {
      answer: ar
        ? `مواعيد ${place.name} المسجلة عندنا: ${lines.join(' · ')}.`
        : `The hours we hold for ${place.name}: ${lines.join(' · ')}.`,
      path: '/offers',
      citations: [],
      items: [],
      service: null,
    };
  }

  if (ASK_PENDING.test(message)) {
    if (viewer.role !== 'ADMIN') {
      return {
        answer: ar
          ? 'عدّاد الطلبات المعلقة ده للإدارة. لو أنت صاحب خدمة، طلباتك اللي مستنية موافقة بتظهر في صفحة التوثيق بحسابك.'
          : 'The pending-requests count belongs to the admin desk. If you run a service, what is waiting for approval shows on the verification page in your own account.',
        path: '/dashboard/verification',
        citations: [],
        items: [],
        service: null,
      };
    }
    /* The same three numbers the admin page puts in front of the same person:
       the verification queue (both review states, not one), offers waiting for
       approval, and orders that nobody has picked up. Counting only
       PENDING_REVIEW made the assistant contradict the page it links to
       (review, 23 Dec 2026). */
    const [verifications, pendingOffers, newOrders] = await Promise.all([
      prisma.verificationRequest.count({ where: { status: { in: ['PENDING_REVIEW', 'UNDER_REVIEW'] } } }),
      prisma.offer.count({ where: { status: 'PENDING_APPROVAL' } }),
      prisma.order.count({ where: { status: 'NEW' } }),
    ]);
    return {
      answer: ar
        ? `المستني تدخل منك دلوقتي: ${fmt(verifications, ar)} طلب توثيق في الطابور، و${fmt(pendingOffers, ar)} عرض مستني موافقة، و${fmt(newOrders, ar)} طلب جديد لسه متقبلش. الأرقام دي هي نفسها اللي في صفحة الإدارة.`
        : `Waiting on you right now: ${fmt(verifications, ar)} verification requests in the queue, ${fmt(pendingOffers, ar)} offers waiting for approval, and ${fmt(newOrders, ar)} new orders nobody has accepted. These are the same figures the admin page shows.`,
      path: '/admin/queue',
      citations: [],
      items: [],
      service: null,
    };
  }

  if (ASK_SALES.test(message)) {
    if (viewer.role !== 'RESTAURANT_OWNER') {
      return {
        answer: ar
          ? 'أرقام المبيعات بتظهر لصاحب المطعم أو الكافيه في لوحته. لو عندك نشاط على سهل، ادخل بحساب النشاط وشوف «المبيعات» في اللوحة.'
          : 'Sales figures belong to a restaurant or cafe owner on their dashboard. If you run a business on SAHL, sign in with that account and the sales total is on the dashboard.',
        path: '/dashboard/restaurant',
        citations: [],
        items: [],
        service: null,
      };
    }
    /* The same definition the dashboard uses: completed, all the owner's shops,
       preview orders left out (review, 22 Dec 2026). */
    const sales = await prisma.order.aggregate({
      where: { restaurant: { ownerId: viewer.userId! }, status: 'COMPLETED', preview: false },
      _sum: { total: true },
      _count: true,
    });
    const completed = sales._count;
    return {
      answer: ar
        ? `مبيعاتك المسجلة: ${money(sales._sum.total)} من ${fmt(completed, ar)} طلب مكتمل، كل فروعك ومع استبعاد طلبات التجربة. الرقم ده هو نفسه اللي في لوحة المطعم.`
        : `Your recorded sales: ${money(sales._sum.total)} across ${fmt(completed, ar)} completed orders, all your shops, preview orders excluded. This is the same figure the restaurant dashboard shows.`,
      path: '/dashboard/restaurant',
      citations: [],
      items: [],
      service: null,
    };
  }

  if (ASK_ORDER.test(message)) {
    if (!viewer.userId) {
      return {
        answer: ar
          ? 'عشان أقول لك طلبك فين، لازم تكون داخل بحسابك. سجّل الدخول وبعدها اسألني تاني وهقولك حالة آخر طلب وآخر حجز.'
          : 'To tell you where your order is, you need to be signed in. Sign in, then ask me again and I will read the status of your latest order and booking.',
        path: '/login',
        citations: [],
        items: [],
        service: null,
      };
    }
    const [order, booking] = await Promise.all([
      prisma.order.findFirst({
        where: { studentId: viewer.userId, preview: false },
        orderBy: { createdAt: 'desc' },
        select: { reference: true, status: true, total: true, createdAt: true, restaurant: { select: { name: true, nameEn: true } } },
      }),
      prisma.rideBooking.findFirst({
        where: { studentId: viewer.userId, preview: false },
        orderBy: { createdAt: 'desc' },
        select: { reference: true, status: true, totalAmount: true, createdAt: true },
      }),
    ]);
    if (!order && !booking) {
      return {
        answer: ar
          ? 'مفيش طلبات ولا حجوزات على حسابك لحد دلوقتي. أول ما تحجز مقعد أو تطلب أكل، حالتهم هتظهر هنا وفي «بروفايلي».'
          : 'No orders or bookings on your account yet. Once you book a seat or order food, the status shows here and on your profile page.',
        path: '/dashboard/student/profile',
        citations: [],
        items: [],
        service: null,
      };
    }
    const parts: string[] = [];
    if (order) {
      const shop = ar ? order.restaurant.name : order.restaurant.nameEn ?? order.restaurant.name;
      const state = ORDER_WORDS[order.status] ?? { ar: order.status, en: order.status };
      parts.push(
        ar
          ? `آخر طلب ${order.reference} من ${shop} بـ${money(order.total)}: ${state.ar}`
          : `Your latest order ${order.reference} from ${shop}, ${money(order.total)}: ${state.en}`,
      );
    }
    if (booking) {
      const state = RIDE_WORDS[booking.status] ?? { ar: booking.status, en: booking.status };
      parts.push(
        ar
          ? `وآخر حجز مقعد ${booking.reference} بـ${money(booking.totalAmount)}: ${state.ar}`
          : `and your latest seat booking ${booking.reference}, ${money(booking.totalAmount)}: ${state.en}`,
      );
    }
    return {
      answer: ar
        ? `${parts.join('. ')}. التفاصيل الكاملة وزرار الإلغاء في «بروفايلي».`
        : `${parts.join('. ')}. The full details and the cancel button are on your profile page.`,
      path: '/dashboard/student/profile',
      citations: [],
      items: [],
      service: null,
    };
  }

  return null;
}

/** The cards under an answer must be the rows the answer names, never a
 *  neighbouring list. A model that writes its own answer can name prices the
 *  catalogue slice does not hold ("from 1400 to 3800" over cards showing 1800,
 *  3800, 1600 in the same breath, review 23 Dec 2026), so a model answer keeps
 *  only the cards it actually cited and drops the rest. */
export function cardsFor(
  items: FastAnswer['items'],
  citations: string[],
  fromModel: boolean,
): FastAnswer['items'] {
  if (!fromModel) return items;
  const cited = new Set(citations);
  return items.filter((row) => cited.has(row.id));
}

/** The cards for a list of ids, whatever table they came from.
 *
 * An answer that names a flat and a room must show a card for each of them, and
 * a card must never appear for something the answer did not name. The model
 * looks rows up by id, so this turns its citations into cards (review,
 * 23 Dec 2026). */
export async function cardsByIds(prisma: PrismaClient, ids: string[], ar = true): Promise<FastAnswer['items']> {
  if (ids.length === 0) return [];
  const [properties, offers, trips, spots] = await Promise.all([
    prisma.property.findMany({
      where: { id: { in: ids } },
      select: { id: true, title: true, titleEn: true, monthlyRent: true, area: true },
    }),
    prisma.offer.findMany({
      where: { id: { in: ids } },
      select: { id: true, title: true, titleEn: true, price: true, restaurant: { select: { area: true } } },
    }),
    prisma.rideTrip.findMany({
      where: { id: { in: ids } },
      select: { id: true, originLabel: true, destinationLabel: true, seatPrice: true },
    }),
    prisma.studySpot.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, nameEn: true, priceFrom: true, area: true },
    }),
  ]);
  const rows: FastAnswer['items'] = [
    ...properties.map((row) => ({ id: row.id, title: ar ? row.title : row.titleEn ?? row.title, price: row.monthlyRent === null ? null : String(row.monthlyRent), area: row.area })),
    ...offers.map((row) => ({ id: row.id, title: ar ? row.title : row.titleEn ?? row.title, price: row.price === null ? null : String(row.price), area: row.restaurant?.area ?? null })),
    ...trips.map((row) => ({ id: row.id, title: `${row.originLabel} → ${row.destinationLabel}`, price: row.seatPrice === null ? null : String(row.seatPrice), area: null })),
    ...spots.map((row) => ({ id: row.id, title: ar ? row.name : row.nameEn ?? row.name, price: row.priceFrom === null ? null : String(row.priceFrom), area: row.area })),
  ];
  /* The order the answer named them in, not the order the tables returned. */
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => byId.get(id)).filter((row): row is FastAnswer['items'][number] => Boolean(row));
}

/** The cheapest row the catalogue actually publishes, whatever slice a model
 *  happened to see.
 *
 *  "The cheapest published room" is a claim about the whole listing, so it is
 *  answered from the whole listing and not from the five rows a model was
 *  handed: the assistant called a 1,400 room the cheapest while a 1,300 room
 *  was published on /housing (owner, 26 Dec 2026). */
export async function cheapestPublished(
  prisma: PrismaClient,
  service: Service,
  ar: boolean,
): Promise<{ id: string; title: string; price: string; area: string | null } | null> {
  try {
    const result = await loadCatalog(prisma, service, { page: 1, locale: ar ? 'ar' : 'en', sort: 'cheap' } as never);
    const row = (result.items ?? [])[0];
    if (!row) return null;
    const price = Number(row.price);
    if (!Number.isFinite(price) || price <= 0) return null;
    return { id: row.id, title: row.title, price: String(price), area: (row.area as string | null) ?? null };
  } catch {
    return null;
  }
}

/** A question that names two services gets an answer about both: a line each,
 *  and the cards of both, so nothing the person asked about is silently
 *  dropped. */
async function answerSeveral(
  prisma: PrismaClient,
  message: string,
  ar: boolean,
  named: Array<{ service: Service; path: string }>,
  locale: 'ar' | 'en',
): Promise<FastAnswer> {
  const term = CHEAP.test(message) ? '' : searchTerm(message);
  const parts: string[] = [];
  const items: FastAnswer['items'] = [];
  for (const entry of named.slice(0, 3)) {
    let total = 0;
    let shown: FastAnswer['items'] = [];
    try {
      total = await countCatalog(prisma, entry.service);
      const result = await loadCatalog(prisma, entry.service, { page: 1, locale, ...(term ? { q: term } : {}) } as never);
      let rows = result.items ?? [];
      if (rows.length === 0 && term) {
        const wider = await loadCatalog(prisma, entry.service, { page: 1, locale } as never);
        rows = wider.items ?? [];
      }
      shown = rows.slice(0, 2).map((row) => ({ id: row.id, title: row.title, price: row.price ?? null, area: row.area ?? null }));
    } catch {
      shown = [];
    }
    items.push(...shown);
    const label = LABEL[entry.service][ar ? 'ar' : 'en'];
    parts.push(
      total > 0
        ? ar
          ? `${fmt(total, ar)} في ${label}`
          : `${fmt(total, ar)} in ${label}`
        : ar
          ? `مفيش ${label} منشور دلوقتي`
          : `nothing published in ${label} right now`,
    );
  }
  const answer = ar
    ? `سؤالك فيه أكتر من حاجة، وده اللي عندنا في كل واحدة: ${parts.join(' · ')}. الكروت تحت من الجداول مباشرة.`
    : `Your question covers more than one service, and this is what we hold in each: ${parts.join(' · ')}. The cards below come straight from the tables.`;
  const first = named[0];
  return { answer, path: first?.path ?? null, citations: items.map((row) => row.id), items, service: first?.service ?? null };
}

/* ---- the minute cache -------------------------------------------------- */
type Cached = { value: FastAnswer & { model?: string }; expires: number };
const CACHE = new Map<string, Cached>();
const TTL = 60_000;

export function cacheGet(key: string): (FastAnswer & { model?: string }) | null {
  const hit = CACHE.get(key);
  if (!hit) return null;
  if (hit.expires < Date.now()) {
    CACHE.delete(key);
    return null;
  }
  return hit.value;
}

export function cacheSet(key: string, value: FastAnswer & { model?: string }): void {
  if (CACHE.size > 500) CACHE.clear();
  CACHE.set(key, { value, expires: Date.now() + TTL });
}

export function cacheKey(message: string, locale: string): string {
  return `${locale}:${normalise(message)}`;
}

/* ------------------------------------------------------------ cheapest row */
/**
 * "What is the cheapest room?" is answered by the cheapest row, and the
 * sentence has to say the number the first row says.
 *
 * The assistant used to answer "the cheapest room is 1600 a month" above a
 * table whose cheapest row was 1400, and the table itself was in no order at
 * all, so the reader had to hunt for the row that proved the sentence wrong
 * (deploy review, 25 Dec 2026). Ordering and wording are both taken from the
 * rows here, never from the model's own prose.
 */
const ASKS_CHEAPEST = /أرخص|ارخص|أقل سعر|اقل سعر|رخيص|يبدأ من|تبدأ من|أقل من|اقل من|cheapest|cheaper|cheap|under|less than|starting/i;

export function asksCheapest(message: string): boolean {
  return ASKS_CHEAPEST.test(normalise(message));
}

type PricedItem = { title: string; price: string | null; area: string | null };

export function cheapestFirst<T extends { price: string | null }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const left = a.price === null ? Number.POSITIVE_INFINITY : Number(a.price);
    const right = b.price === null ? Number.POSITIVE_INFINITY : Number(b.price);
    return left - right;
  });
}

const latinDigits = (text: string) =>
  text
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));

/** Does the sentence carry this exact amount? */
export function mentionsPrice(answer: string, price: number): boolean {
  const rounded = Math.round(price);
  return [...latinDigits(answer).matchAll(/\d[\d,]*/g)].some((match) => {
    const value = Number(match[0].replace(/,/g, ''));
    return Math.abs(value - rounded) <= 1;
  });
}

/** One sentence, built from the row itself. */
export function cheapestSentence(
  item: PricedItem,
  ar: boolean,
  price: number,
  /* A room is priced by the month; an offer, a seat and a study spot are not,
     and a sentence that says "a month" about them is a wrong claim of the same
     kind as a wrong number (owner, 26 Dec 2026). */
  period: 'month' | null = 'month',
): string {
  const amount = new Intl.NumberFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', { maximumFractionDigits: 0 }).format(price);
  const where = item.area ? (ar ? ` في ${item.area}` : ` in ${item.area}`) : '';
  if (period === null) {
    return ar ? `أرخص حاجة لقيتها: ${item.title}${where}، بـ ${amount} جنيه.` : `The cheapest one I found is ${item.title}${where}, at ${amount} EGP.`;
  }
  return ar
    ? `أرخص حاجة لقيتها: ${item.title}${where}، بـ ${amount} جنيه في الشهر.`
    : `The cheapest one I found is ${item.title}${where}, at ${amount} EGP a month.`;
}

export async function reconcileCheapest<T extends { id: string; title: string; price: string | null; area: string | null }>(
  prisma: PrismaClient | null,
  message: string,
  items: T[],
  answer: string,
  ar: boolean,
  service: Service | null,
): Promise<{ items: T[]; answer: string; replaced: boolean; changed: boolean }> {
  const wantsCheapest = asksCheapest(message);
  if (!wantsCheapest) return { items, answer, replaced: false, changed: false };
  /* "The cheapest published X" is a claim about the whole listing: the row that
     answers it comes from the catalogue, not from the slice a model saw
     (owner, 26 Dec 2026). */
  let rows: T[] = items;
  if (service && prisma) {
    const global = await cheapestPublished(prisma, service, ar);
    if (global && !rows.some((row) => row.id === global.id)) {
      rows = [global as unknown as T, ...rows];
    }
  }
  const ordered = cheapestFirst(rows);
  const changed = ordered.length !== items.length || ordered.some((row, index) => row.id !== items[index]?.id);
  const cheapest = ordered[0];
  const price = !cheapest || cheapest.price === null ? null : Number(cheapest.price);
  if (!cheapest || price === null || !Number.isFinite(price) || price <= 0) {
    return { items: ordered, answer, replaced: false, changed };
  }
  /* The sentence must name the row it prices, not only carry the number: a
     sentence that said a 1,600 room costs 1,400 kept its wrong name because
     the number existed somewhere in it (owner, 26 Dec 2026). */
  if (answer.includes(cheapest.title) && mentionsPrice(answer, price)) {
    return { items: ordered, answer, replaced: false, changed };
  }
  return { items: ordered, answer: cheapestSentence(cheapest, ar, price, service === 'housing' ? 'month' : null), replaced: true, changed: true };
}
