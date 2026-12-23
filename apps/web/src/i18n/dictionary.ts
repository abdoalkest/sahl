/**
 * Every user-facing string, in Arabic and English.
 *
 * Arabic is the default language and the source of truth for tone: plain,
 * direct Egyptian-schooled Arabic that a Tanta student would actually read.
 * English mirrors it; it is not a machine translation of a marketing voice.
 */
export const dictionary = {
  'brand.name': { ar: 'سهل', en: 'SAHL' },
  'brand.tagline': { ar: 'حياتك الجامعية أسهل', en: 'Make student life easier' },
  'brand.city': { ar: 'طنطا · جامعة طنطا', en: 'Tanta · Tanta University' },

  'nav.home': { ar: 'الرئيسية', en: 'Home' },
  'nav.services': { ar: 'الخدمات', en: 'Services' },
  'nav.offers': { ar: 'العروض', en: 'Offers' },
  'nav.housing': { ar: 'السكن', en: 'Housing' },
  'nav.cafes': { ar: 'الكافيهات', en: 'Cafes' },
  'nav.transport': { ar: 'المواصلات', en: 'Rides' },
  'nav.studySpots': { ar: 'أماكن المذاكرة', en: 'Study spots' },
  'nav.search': { ar: 'بحث', en: 'Search' },
  'nav.more': { ar: 'المزيد', en: 'More' },
  'nav.assistant': { ar: 'مساعد سهل', en: 'Assistant' },
  'nav.about': { ar: 'من نحن', en: 'About' },
  'nav.faq': { ar: 'الأسئلة الشائعة', en: 'FAQ' },
  'nav.contact': { ar: 'تواصل معنا', en: 'Contact' },
  'nav.searchLabel': { ar: 'بحث في سهل', en: 'Search SAHL' },
  'nav.searchPlaceholder': { ar: 'ابحث في سهل', en: 'Search SAHL' },
  'nav.searchGo': { ar: 'ابدأ البحث', en: 'Run search' },
  'nav.login': { ar: 'تسجيل الدخول', en: 'Sign in' },
  'nav.register': { ar: 'إنشاء حساب', en: 'Create account' },
  'nav.openMenu': { ar: 'فتح القائمة', en: 'Open menu' },
  'nav.closeMenu': { ar: 'إغلاق القائمة', en: 'Close menu' },
  'nav.skipToContent': { ar: 'تخطَّ إلى المحتوى', en: 'Skip to content' },
  'nav.languageSwitch': { ar: 'English', en: 'العربية' },
  'nav.languageSwitchLabel': { ar: 'تغيير اللغة', en: 'Change language' },

  'hero.eyebrow': { ar: 'منصة خدمات الحياة الجامعية', en: 'The student life platform' },
  'hero.title': { ar: 'حياتك الجامعية أسهل', en: 'Student life, made easier' },
  'hero.subtitle': {
    ar: 'سكن طلابي موثّق، مواصلات بين طنطا والجامعة، أماكن للمذاكرة، وعروض من المطاعم والمتاجر — كل ده في مكان واحد.',
    en: 'Verified student housing, rides between Tanta and campus, places to study, and offers from restaurants and shops — all in one place.',
  },
  'hero.searchLabel': { ar: 'ابحث في سهل', en: 'Search SAHL' },
  'hero.searchPlaceholder': {
    ar: 'دوّر على سكن، رحلة، أو عرض…',
    en: 'Search housing, rides or offers…',
  },
  'hero.searchButton': { ar: 'ابحث', en: 'Search' },
  'hero.searchScope': { ar: 'نطاق البحث', en: 'Search in' },
  'hero.quickLabel': { ar: 'أفكار للبحث', en: 'Search ideas' },
  'hero.quick.housing': { ar: 'سكن قريب من الجامعة', en: 'Housing near campus' },
  'hero.quick.rides': { ar: 'توصيلة من المحلة', en: 'A ride from El Mahalla' },
  'hero.quick.study': { ar: 'مكان هادي فيه واي فاي', en: 'A quiet place with Wi-Fi' },
  'hero.quick.offers': { ar: 'عروض المطاعم', en: 'Restaurant offers' },
  'hero.note': {
    ar: 'تقدر تتصفح سهل من غير حساب.',
    en: 'Explore SAHL without an account.',
  },

  'services.eyebrow': { ar: 'خدماتنا', en: 'Our services' },
  'services.title': { ar: 'أربع خدمات، منصة واحدة', en: 'Four services, one platform' },
  'services.subtitle': {
    ar: 'كل خدمة ليها صفحتها وقواعدها وطريقة توثيق لمقدميها.',
    en: 'Each service has its own page, its own rules and its own provider verification.',
  },
  'services.open': { ar: 'افتح الخدمة', en: 'Open service' },

  'offers.eyebrow': { ar: 'عروض الطلاب', en: 'Student offers' },
  'offers.title': { ar: 'عروض معتمدة من الإدارة', en: 'Offers approved by the team' },
  'offers.subtitle': {
    ar: 'المطاعم والكافيهات والمتاجر بتعرض أكلها وعروضها من لوحة تحكمها، والإدارة بتراجعها قبل ما تنشر.',
    en: 'Restaurants, cafes and shops publish their food and offers from their own dashboard, and the team reviews each one before it goes live.',
  },
  'offers.viewAll': { ar: 'كل العروض', en: 'All offers' },
  'offers.emptyTitle': { ar: 'لسه مفيش عروض معتمدة', en: 'No approved offers yet' },
  'offers.emptyBody': {
    ar: 'أول ما نشاط في طنطا يرفع عرضه ويوافق عليه فريق سهل، هيظهر هنا بصورته وسعره وشروطه.',
    en: 'As soon as a business in Tanta publishes an offer and the SAHL team approves it, it appears here with its photo, price and terms.',
  },
  'offers.emptyCta': { ar: 'سجّل نشاطك على سهل', en: 'List your business' },

  'explore.eyebrow': { ar: 'استكشف', en: 'Explore' },
  'explore.title': { ar: 'اللي متاح على سهل الآن', en: 'What is on SAHL right now' },
  'explore.subtitle': {
    ar: 'كل حاجة بتظهر هنا جاية من قاعدة البيانات الفعلية. اللي مش موجود، بنقول إنه مش موجود.',
    en: 'Everything here comes from the live database. When nothing is there, we say so.',
  },
  'explore.tab.housing': { ar: 'السكن', en: 'Housing' },
  'explore.tab.transport': { ar: 'الرحلات', en: 'Rides' },
  'explore.tab.study': { ar: 'أماكن المذاكرة', en: 'Study spots' },
  'explore.empty.housing': {
    ar: 'مفيش عقارات منشورة حاليًا. العقار بيتنشر بعد مراجعة مستندات الملكية أو حق التأجير.',
    en: 'No published properties yet. A property goes live after its ownership or rental-right documents are reviewed.',
  },
  'explore.empty.transport': {
    ar: 'مفيش رحلات منشورة حاليًا. السائق بينشر رحلته بعد اعتماد توثيقه وسيارته.',
    en: 'No published rides yet. A driver publishes a ride after their verification and vehicle are approved.',
  },
  'explore.empty.study': {
    ar: 'مفيش أماكن مذاكرة منشورة حاليًا. المكان بيظهر بعد ما بياناته ومواعيده تتأكد.',
    en: 'No study spots published yet. A place appears once its details and hours are confirmed.',
  },
  'explore.count': { ar: 'عدد النتائج', en: 'Results' },

  'how.eyebrow': { ar: 'إزاي بتشتغل', en: 'How it works' },
  'how.title': { ar: 'من البحث للحجز في ثلاث خطوات', en: 'From search to booking in three steps' },
  'how.step1.title': { ar: 'ابحث', en: 'Search' },
  'how.step1.body': {
    ar: 'اختار الخدمة، حدد منطقتك وميزانيتك، وشوف اللي متاح فعلًا.',
    en: 'Pick a service, set your area and budget, and see what is actually available.',
  },
  'how.step2.title': { ar: 'اتأكد من التوثيق', en: 'Check the verification' },
  'how.step2.body': {
    ar: 'كل مقدم خدمة ليه حالة توثيق واضحة: موثّق، قيد المراجعة، أو موقوف.',
    en: 'Every provider carries a clear verification state: verified, under review, or suspended.',
  },
  'how.step3.title': { ar: 'احجز أو اطلب', en: 'Book or order' },
  'how.step3.body': {
    ar: 'ابعت طلبك، وتابع حالته من لوحة حسابك لحد ما يخلص.',
    en: 'Send your request and follow its status from your dashboard until it is done.',
  },

  'ai.eyebrow': { ar: 'SAHL AI', en: 'SAHL AI' },
  'ai.title': { ar: 'قريبًا: مساعد بيفهم كلامك', en: 'Coming later: a search assistant' },
  'ai.body': {
    ar: 'اسأل بالعربي أو الإنجليزي: «عايز شقة قريبة من جامعة طنطا، غرفتين، ومش أكتر من ٤٠٠٠ جنيه». المساعد بيحوّل الكلام لمعايير بحث، ويدوّر في البيانات الحقيقية بس.',
    en: 'Ask in Arabic or English: “I want a flat near Tanta University, two rooms, no more than 4,000 pounds.” The assistant turns that into search criteria and looks only at real data.',
  },
  'ai.rule1': { ar: 'مابيخترعش نتائج', en: 'It never invents a result' },
  'ai.rule2': { ar: 'بيوضح لو مفيش حاجة مناسبة', en: 'It says when nothing matches' },
  'ai.rule3': { ar: 'مابيحجزش من غير موافقتك', en: 'It never books without your approval' },
  'ai.cta': { ar: 'اعرف أكتر عن SAHL AI', en: 'More about SAHL AI' },

  'join.eyebrow': { ar: 'انضم', en: 'Join' },
  'join.title': { ar: 'سهل بيتبني في طنطا، خطوة بخطوة', en: 'SAHL is being built in Tanta, step by step' },
  'join.body': {
    ar: 'لو طالب، التسجيل لسه مش مفتوح. لما يبدأ، هيكون فيه حساب للطالب وحسابات لمقدمي الخدمات.',
    en: 'Registration is not open yet. Students and providers will have separate accounts when it opens.',
  },
  'join.studentCta': { ar: 'حساب طالب', en: 'Student account' },
  'join.providerCta': { ar: 'حساب مقدم خدمة', en: 'Provider account' },

  'footer.about': {
    ar: 'سهل منصة خدمات الحياة الجامعية في طنطا، بتبدأ بجامعة طنطا وتتوسع بعدها.',
    en: 'SAHL is the student life services platform in Tanta, starting with Tanta University and expanding from there.',
  },
  'footer.services': { ar: 'الخدمات', en: 'Services' },
  'footer.platform': { ar: 'المنصة', en: 'Platform' },
  'footer.legal': { ar: 'السياسات', en: 'Policies' },
  'footer.privacy': { ar: 'سياسة الخصوصية', en: 'Privacy policy' },
  'footer.terms': { ar: 'الشروط والأحكام', en: 'Terms and conditions' },
  'footer.contact': { ar: 'تواصل معنا', en: 'Contact us' },
  'footer.rights': { ar: 'كل الحقوق محفوظة', en: 'All rights reserved' },
  'footer.built': { ar: 'بيتبني في طنطا', en: 'Built in Tanta' },

  'state.loading': { ar: 'بنجهّز البيانات…', en: 'Loading…' },
  'state.retry': { ar: 'حاول تاني', en: 'Try again' },
  'state.errorTitle': { ar: 'مقدرناش نجيب البيانات', en: 'We could not load this' },
  'state.errorBody': {
    ar: 'حصلت مشكلة في الاتصال بالخدمة. جرّب تاني بعد لحظات.',
    en: 'The service did not answer. Try again in a moment.',
  },
  'state.notConfiguredTitle': { ar: 'قاعدة البيانات مش متصلة', en: 'The database is not connected' },
  'state.notConfiguredBody': {
    ar: 'النسخة دي من سهل لسه مش متوصلة بقاعدة بيانات، فمفيش بيانات نعرضها. مش بنعرض بيانات تجريبية على إنها حقيقية.',
    en: 'This build of SAHL is not connected to a database yet, so there is nothing to show. We do not present sample data as real.',
  },
  'state.emptyDefault': { ar: 'مفيش حاجة لعرضها دلوقتي', en: 'Nothing to show yet' },
  'state.notBuiltTitle': { ar: 'الصفحة دي لسه بتتبني', en: 'This page is not built yet' },
  'state.notBuiltBody': {
    ar: 'إحنا بنسلّم سهل على مراحل. الصفحة دي متسجلة في الخطة، ومش جاهزة في النسخة الحالية.',
    en: 'SAHL ships in stages. This page is planned and is not part of the current build.',
  },
  'state.backHome': { ar: 'ارجع للرئيسية', en: 'Back to home' },

  'units.egp': { ar: 'ج.م', en: 'EGP' },
  'units.perMonth': { ar: 'شهريًا', en: 'per month' },
  'units.perSeat': { ar: 'للمقعد', en: 'per seat' },
  'units.rooms': { ar: 'غرف', en: 'rooms' },
  'units.seats': { ar: 'مقاعد متاحة', en: 'seats left' },
  'units.from': { ar: 'يبدأ من', en: 'from' },

  'dash.title.student': { ar: 'لوحة الطالب', en: 'Student dashboard' },
  'dash.title.driver': { ar: 'لوحة السائق', en: 'Driver dashboard' },
  'dash.title.property': { ar: 'لوحة صاحب السكن', en: 'Property owner dashboard' },
  'dash.title.restaurant': { ar: 'لوحة النشاط', en: 'Business dashboard' },
  'dash.title.admin': { ar: 'لوحة الإدارة', en: 'Admin dashboard' },
  'dash.shellNote': {
    ar: 'الشكل ده هو هيكل اللوحة. البيانات بتيجي من الـAPI بعد تسجيل الدخول.',
    en: 'This is the dashboard shell. Data arrives from the API after sign-in.',
  },
  'dash.noData': { ar: 'مفيش بيانات بعد', en: 'No data yet' },
  'dash.noDataBody': {
    ar: 'مفيش سجلات حقيقية في القسم ده لحد الآن، فمش بنعرض أرقام.',
    en: 'This section holds no real records yet, so we do not show numbers.',
  },
  'dash.signOut': { ar: 'تسجيل الخروج', en: 'Sign out' },
  'dash.signOutAsk': { ar: 'متأكد إنك عايز تخرج؟', en: 'Sure you want to sign out?' },
  'dash.signOutYes': { ar: 'أيوه، اخرج', en: 'Yes, sign out' },
  'dash.signOutNo': { ar: 'لأ، خليني', en: 'No, stay' },
  'dash.signingOut': { ar: 'بنخرج…', en: 'Signing out…' },
  'dash.backToSite': { ar: 'رجوع للموقع', en: 'Back to site' },
  'dash.account': { ar: 'الحساب', en: 'Account' },
  'dash.notifications': { ar: 'الإشعارات', en: 'Notifications' },
  'dash.verificationState': { ar: 'حالة التوثيق', en: 'Verification' },
  'dash.verifiedGate': {
    ar: 'النشر بيتفتح بعد موافقة الإدارة على التوثيق.',
    en: 'Publishing opens after the team approves your verification.',
  },

  'design.title': { ar: 'نظام تصميم سهل', en: 'SAHL design system' },
  'design.subtitle': {
    ar: 'كل لون وخط ومسافة ومكوّن في مكان واحد، ومعروض في الاتجاهين.',
    en: 'Every colour, type step, space and component in one place, shown in both directions.',
  },
  'design.direction': { ar: 'الاتجاه', en: 'Direction' },
} as const;

export type DictionaryKey = keyof typeof dictionary;
