-- The about page, in the owner's own words. The seeded row said "draft for
-- review" and explained nothing, which is what a visitor read.
INSERT INTO "platform_pages" ("key", "title_ar", "title_en", "body_ar", "body_en", "updated_at")
VALUES ('about', 'من نحن', 'About SAHL', 'سهل منصة طلاب طنطا وجامعة طنطا: سكن، رحلات، عروض، وأماكن مذاكرة — بأسعار معلنة من أصحابها، ومقدّم خدمة موثّق قبل ما ينشر.

الخدمات الأربعة: السكن (أوض وشقق قريبة من الجامعة بصور وأسعار)، الرحلات (مقاعد بين طنطا والجامعة والمدن حوالينها)، العروض (أكل المطاعم والكافيهات وخصومات الطلبة)، وأماكن المذاكرة (دليل أماكن بمواعيدها وإمكانياتها).

إزاي بتشتغل: كل حاجة بتتعرض بسعرها قبل ما تطلب، وصاحب الخدمة لازم يكون موثّق وموافق عليه من الإدارة قبل ما ينشر. الطالب بيدور، بيقارن، وبيبعت طلبه، والإدارة بتراجع أي شكوى أو بلاغ.

الذكاء الاصطناعي في سهل:
ومن أهم الإضافات اللي قدمناها في SAHL هي الذكاء الاصطناعي (AI)، وده بيخدم طرفين:

أولاً: الإدارة (Admin): أضفنا AI يساعد الإدارة في تقييم العقارات من حيث الحالة والإمكانيات ومقارنة الأسعار، وكمان تقييم الرحلات حسب المسافة والسعر، وتحديد السعر المناسب للرحلة بحيث يكون فيه حد أقصى للسعر، وصاحب العربية ميقدرش يتخطاه. كمان بيساعد في مراجعة بيانات التوثيق وفرز الطلبات والمعلومات اللي محتاجة مراجعة من الإدارة.

ثانياً: الطالب (User): وفرنا مساعد شخصي ذكي يقدر الطالب يتكلم معاه ويوصف احتياجاته أو المشكلة اللي بيواجهها. مثلاً لو بيدور على سكن، الـAI بيبحث داخل المنصة عن أقرب اختيارات مناسبة لميزانيته ومتطلباته. ونفس الفكرة في المواصلات والعروض وأماكن المذاكرة، بحيث يرشح له الاختيارات الأنسب.

وكمان لو الطالب عنده شكوى أو مشكلة، يقدر يبلغ المساعد، وهو يحول البلاغ للإدارة لمراجعته ومتابعته.

وبكده الذكاء الاصطناعي في SAHL مش مجرد شات، لكنه أداة بتساعد الإدارة في اتخاذ قرارات أفضل، وبتسهّل على الطالب الوصول للخدمة المناسبة ليه.

إزاي تنضم: لو عندك أوضة أو عربية أو مطعم أو كافيه أو مكان للمذاكرة، اعمل حساب مقدّم خدمة، ارفع بياناتك ومستنداتك وصور مكانك، واستنى موافقة الإدارة. بعد الموافقة تقدر تنشر وتستقبل طلبات.', 'SAHL is the student platform for Tanta and Tanta University: housing, rides, offers and study spots, with prices published by their owners and every provider verified before publishing.

The four services: housing (rooms and flats near campus with photos and prices), rides (seats between Tanta, the university and the towns around it), offers (restaurant and café food and student discounts), and study spots (a directory of places with their hours and facilities).

How it works: everything shows its price before you ask, and a provider has to be verified and approved by the desk before publishing. A student searches, compares and sends a request, and the desk follows up on any complaint.

Artificial intelligence at SAHL:
Artificial intelligence is one of the most important additions at SAHL, and it serves two sides. For the desk, it helps assess properties by condition, facilities and price against the market, assess rides by distance and price, set a fair ride price with a ceiling the driver cannot exceed, and help review verification data and sort what needs attention. For the student, there is a personal assistant that takes a need or a problem in plain words: looking for housing, it searches inside the platform for the closest options that fit the budget and the requirements, and the same for rides, offers and study spots. A complaint can be reported to the assistant, which hands it to the desk to review and follow up.

How to join: if you have a room, a car, a restaurant, a café or a study place, create a provider account, upload your details, documents and photos, and wait for the desk to approve. Once approved you can publish and receive requests.', now())
ON CONFLICT ("key") DO UPDATE SET
  "title_ar" = EXCLUDED."title_ar",
  "title_en" = EXCLUDED."title_en",
  "body_ar" = EXCLUDED."body_ar",
  "body_en" = EXCLUDED."body_en",
  "updated_at" = now();
