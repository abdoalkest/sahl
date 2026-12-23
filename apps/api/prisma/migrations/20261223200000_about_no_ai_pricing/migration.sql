-- The about page promised what the product does not do: that the assistant
-- prices flats and rides and judges their condition. It finds and ranks what is
-- published; a person decides. The paragraph now says that, and the two roles
-- are named in Arabic (owner, 23 Dec 2026).
UPDATE "platform_pages"
SET "body_ar" = 'سهل منصة طلاب طنطا وجامعة طنطا: سكن، رحلات، عروض، وأماكن مذاكرة — بأسعار معلنة من أصحابها، ومقدّم خدمة موثّق قبل ما ينشر.

الخدمات الأربعة: السكن (أوض وشقق قريبة من الجامعة بصور وأسعار)، الرحلات (مقاعد بين طنطا والجامعة والمدن حوالينها)، العروض (أكل المطاعم والكافيهات وخصومات الطلبة)، وأماكن المذاكرة (دليل أماكن بمواعيدها وإمكانياتها).

إزاي بتشتغل: كل حاجة بتتعرض بسعرها قبل ما تطلب، وصاحب الخدمة لازم يكون موثّق وموافق عليه من الإدارة قبل ما ينشر. الطالب بيدور، بيقارن، وبيبعت طلبه، والإدارة بتراجع أي شكوى أو بلاغ.

المساعد: المساعد بيساعد الطالب يلاقي اللي يناسبه بين الحاجات المنشورة — بيدوّر ويقارن ويرشّح من البيانات اللي على المنصة نفسها، ومش بيسعّر ولا بيقيّم عقار أو رحلة بنفسه، والقرار النهائي دايمًا لصاحب المكان أو للإدارة (مدير النظام). والطالب (مستخدم) لو عنده شكوى أو مشكلة يقدر يبلّغ المساعد، وهو بيحوّل البلاغ للإدارة لمتابعته.

إزاي تنضم: لو عندك أوضة أو عربية أو مطعم أو كافيه أو مكان للمذاكرة، اعمل حساب مقدّم خدمة، ارفع بياناتك ومستنداتك وصور مكانك، واستنى موافقة الإدارة. بعد الموافقة تقدر تنشر وتستقبل طلبات.',
    "body_en" = 'SAHL is the student platform for Tanta and Tanta University: housing, rides, offers and study spots, with prices published by their owners and every provider verified before publishing.

The four services: housing (rooms and flats near campus with photos and prices), rides (seats between Tanta, the university and the towns around it), offers (restaurant and café food and student discounts), and study spots (a directory of places with their hours and facilities).

How it works: everything shows its price before you ask, and a provider has to be verified and approved by the desk before publishing. A student searches, compares and sends a request, and the desk follows up on any complaint.

The assistant: it helps a student find what fits among the listings that are already published. It searches, compares and ranks from the platform''s own data. It does not set prices and does not judge a flat or a ride; the owner of the listing and the desk (admin) make those decisions. A student (user) can report a problem to the assistant, which hands it to the desk to follow up.

How to join: if you have a room, a car, a restaurant, a café or a study place, create a provider account, upload your details, documents and photos, and wait for the desk to approve. Once approved you can publish and receive requests.',
    "updated_at" = now()
WHERE "key" = 'about';
