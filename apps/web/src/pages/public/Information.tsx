import { useEffect, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { SERVICE_CATALOGUE } from '@sahl/shared';
import { ArrowForwardIcon, SERVICE_ICONS } from '../../components/icons';
import { Badge, Button, Input, Select, Textarea } from '../../components/ui/primitives';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError, catalogRequest } from '../../lib/api';
import { formatNumber } from '../../lib/format';

type Text = readonly [string,string];
type Info = 'about'|'services'|'faq'|'contact'|'privacy'|'terms'|'refunds'|'transport-policy'|'payment-policy'|'ai';
const data:Record<Info,{title:Text;summary:Text;blocks?:Array<readonly [Text,Text]>;sources?:Array<readonly [Text,string]>}>={
  about:{title:['من نحن','About SAHL'],summary:['سهل منصة طلاب طنطا وجامعة طنطا: سكن، رحلات، عروض، وأماكن مذاكرة — بأسعار معلنة من أصحابها، ومقدّم خدمة موثّق قبل ما ينشر.','SAHL is the student platform for Tanta and Tanta University: housing, rides, offers and study spots, with prices published by their owners and every provider verified before publishing.'],blocks:[
    [['الخدمات الأربعة','The four services'],['السكن: أوض وشقق قريبة من الجامعة بصور وأسعار. الرحلات: مقاعد بين طنطا والجامعة والمدن حوالينها. العروض: أكل المطاعم والكافيهات وخصومات الطلبة. أماكن المذاكرة: دليل أماكن للمذاكرة بمواعيدها وإمكانياتها.','Housing: rooms and flats near campus with photos and prices. Rides: seats between Tanta, the university and the towns around it. Offers: restaurant and café food and student discounts. Study spots: a directory of places to study with their hours and facilities.']],
    [['إزاي بتشتغل','How it works'],['كل حاجة في سهل بتتعرض بسعرها قبل ما تطلب، وصاحب الخدمة لازم يكون موثّق وموافق عليه من الإدارة قبل ما ينشر. الطالب بيدور، بيقارن، وبيبعت طلبه، والإدارة بتراجع أي شكوى أو بلاغ.','Everything on SAHL shows its price before you ask, and a provider has to be verified and approved by the desk before publishing. A student searches, compares and sends a request, and the desk follows up on any complaint.']],
    [['الذكاء الاصطناعي في سهل','Artificial intelligence at SAHL'],['فيه مساعد ذكي بيراجع ويقيّم العقارات والرحلات والعروض وأماكن المذاكرة، وبيعدّي على أكتر من تجربة عشان يطلّع أحسن نتيجة.','An assistant reviews and assesses housing, rides, offers and study spots, trying more than one pass before it settles on the best result.']],
    [['إزاي تنضم','How to join'],['لو عندك أوضة أو عربية أو مطعم أو كافيه أو مكان للمذاكرة، اعمل حساب مقدّم خدمة، ارفع بياناتك ومستنداتك وصور مكانك، واستنى موافقة الإدارة. بعد الموافقة تقدر تنشر وتستقبل طلبات.','If you have a room, a car, a restaurant, a café or a study place, create a provider account, upload your details, documents and photos, and wait for the desk to approve. Once approved you can publish and receive requests.']]]},
  services:{title:['خدماتنا','Our services'],summary:['أربع خدمات للحياة الجامعية. العروض بتجمع أكل المطاعم وخصومات الطلاب.','Four services for student life. Offers include restaurant food and student discounts.']},
  faq:{title:['الأسئلة الشائعة','Frequently asked questions'],summary:['التصفح، التوثيق، والفرق بين الخدمات.','Browsing, verification and how each service works.'],blocks:[
    [['هل لازم أسجّل عشان أتصفح؟','Do I need an account to browse?'],['لأ. التصفح مفتوح. لما الطلبات تفتح، هتحتاج حساب طالب موثّق عشان تحجز مقعد أو تبعت طلب سكن أو تطلب أكل من عرض.','No. Browsing is open. Once transactions open, you will need a verified student account to book a ride, request housing or order food from an offer.']],
    [['إيه الفرق بين أماكن المذاكرة والمطاعم؟','How are study spots different from restaurant offers?'],['أماكن المذاكرة دليل للاستكشاف بس: صور وعنوان ومواعيد وتقييمات. المطاعم بتعرض الأكل من خلال العروض، من غير صفحة مطعم أو منيو عام.','Study spots are a directory for finding a place: photos, address, hours and reviews. Restaurants list food through Offers, without a public restaurant page or menu.']],
    [['إمتى بيانات المالك تظهر؟','When can I see the property owner’s contact details?'],['مش بتظهر للعامة. بعد ما تسجّل الدخول وتوثّق الموبايل وتبعت طلب على العقار نفسه، تقدر تشوف بيانات التواصل بعد تشغيل الميزة.','They are never public. Once this is available, a signed-in student can see the contact details only after verifying their phone and sending a request for that property.']],
    [['إزاي هدفع لو بطلب أكل؟','How will I pay for a food offer?'],['الاستلام أو التوصيل حسب اختيار مقدم العرض. الدفع الإلكتروني مش شغّال في النسخة دي، ومفيش دفع أو طلب فعلي لسه.','Pickup and delivery depend on the offer. Online payment and live ordering are not available in this build.']],
    [['إمتى أقدر أسيب تقييم؟','When can I leave a review?'],['بعد اكتمال معاملة حقيقية في نفس الخدمة. الإدارة بتراجع التقييمات اللي ييجي عليها بلاغ.','Only after a completed transaction on that service. Admins review reported reviews.']]]},
  contact:{title:['تواصل معنا','Contact SAHL'],summary:['ابعت استفسار للدعم أو الشراكات أو الخصوصية. متبعتش صور بطاقة أو بيانات دفع في الرسالة.','Send a support, partnership or privacy question. Do not include ID documents or payment details.']},
  privacy:{title:['سياسة الخصوصية','Privacy policy'],summary:['مسودة للمراجعة قبل الإطلاق. مش سياسة نهائية ومش استشارة قانونية.','Draft for review before launch. Not a final policy or legal advice.'],blocks:[
    [['إيه البيانات اللي هنستخدمها؟','What information would we use?'],['بيانات الحساب والتواصل، بيانات الخدمة والطلبات، والحد الأدنى من مستندات التوثيق المطلوبة للدور. بيانات الدفع الحساسة لا تتخزن في سهل.','Account and contact details, activity and service records, and only the verification documents needed for each role. SAHL will not store sensitive card details.']],
    [['المشاركة والتخزين','Sharing and storage'],['المستندات مش عامة. الوصول للمراجعين المخوّلين بس. نحدد فترات الاحتفاظ وأماكن التخزين والأطراف المسموح لها بالوصول قبل جمع المستندات. لازم تتراجع شروط نقل البيانات خارج مصر قبل تفعيل أي خدمة خارجية.','Verification documents are private and restricted to authorized reviewers. Set retention periods, hosting locations and access rules before collecting documents. Review cross-border transfer requirements before turning on outside services.']],
    [['الحقوق والطلبات','Rights and requests'],['مسار لطلب نسخة من البيانات أو تصحيحها أو حذف الحساب. قبل الإطلاق نحدد الجهة المسؤولة وعنوانها وطريقة التحقق من هوية صاحب الطلب ومدة الرد.','Provide a way to request access, corrections or account deletion. Before launch, name the responsible entity, its contact address, identity-verification process and response period.']]],sources:[[['مركز حماية البيانات الشخصية المصري','Egyptian Personal Data Protection Center'],'https://pdpc.gov.eg/en/laws-regulations']]},
  terms:{title:['الشروط والأحكام','Terms and conditions'],summary:['مسودة للمراجعة قبل الإطلاق. مش سياسة نهائية ومش استشارة قانونية.','Draft for review before launch. Not a final policy or legal advice.'],blocks:[
    [['الحسابات والنشر','Accounts and publishing'],['بيانات التسجيل لازم تكون صحيحة. موافقة الإدارة تسبق نشر خدمات محتاجة توثيق. يمنع الاحتيال والإعلانات الكاذبة أو مضايقة المستخدمين.','Use accurate account information. Admin approval comes before publishing services that require verification. Fraud, false listings and harassment are prohibited.']],
    [['الطلب والإلغاء','Requests and cancellations'],['اعرض السعر الإجمالي وشروط الإلغاء قبل التأكيد. الطلب مش قبول تلقائي. سياسة كل خدمة وتوقيت الإلغاء والاسترداد لازم يتحددوا قبل فتح التشغيل.','Show the full price and cancellation terms before confirmation. A request does not mean automatic acceptance. Set cancellation and refund rules by service before operations begin.']],
    [['المراجعات والبلاغات','Reviews and reports'],['التقييم مرتبط بتجربة مكتملة في نفس الخدمة. الإدارة تراجع البلاغات وتوثّق القرار.','A review requires a completed transaction on the relevant service. Admins review reports and record their decision.']]]},
  refunds:{title:['سياسة الاسترجاع والإلغاء','Refund and cancellation policy'],summary:['إمتى تقدر تلغي، وإمتى يترجع لك مبلغ. مسودة للمراجعة قبل الإطلاق.','When you can cancel and when money comes back. Draft for review before launch.'],blocks:[
    [['قبل تأكيد الطلب','Before a booking is confirmed'],['كل خدمة بتعرض شروط الإلغاء قبل التأكيد. الطلب مش مقبول تلقائي، ولو الطلب اترفض مفيش أي مبلغ مستحق.','Every service shows its cancellation terms before you confirm. A request is not an automatic acceptance, and a declined request costs nothing.']],
    [['الإلغاء والاسترداد','Cancelling and refunds'],['الدفع الإلكتروني مش شغّال في النسخة دي، والدفع نقدي عند الاستلام أو التوصيل. لما يتفعّل الدفع الإلكتروني هننشر مدة الاسترداد وطريقته قبل أي تشغيل، والاسترداد بيرجع لنفس وسيلة الدفع.','Online payment is not active in this build; payment is cash at pickup or delivery. Before online payment is turned on, we will publish the refund period and route, and a refund goes back to the method that paid.']],
    [['لو المشكلة من عندنا','When the problem is ours'],['لو الخدمة ما اتنفذتش أو وصلت غلط، بنراجع الطلب وبنرجّع المبلغ كامل لو المشكلة من عند مقدم الخدمة أو من عندنا.','If a service was not delivered or arrived wrong, we review the order and refund it in full when the fault is the provider’s or ours.']]]},
  'transport-policy':{title:['سياسة المواصلات','Transport policy'],summary:['مسودة للمراجعة قبل الإطلاق. مش تصريح تشغيل ولا استشارة قانونية.','Draft for review before launch. Not an operating permit or legal advice.'],blocks:[
    [['شروط التشغيل','Before rides open'],['مافيش نشر أو قبول حجوزات قبل مراجعة السائق والسيارة واستكمال أي تراخيص وتأمينات مطلوبة. يتراجع مع مختص انطباق قواعد النقل البري عبر التطبيقات في مصر على خدمة سهل.','Do not publish rides or accept bookings before checking the driver and vehicle and meeting applicable licensing and insurance requirements. Have a specialist assess how Egyptian app-based road transport rules apply to SAHL.']],
    [['قبل حجز مقعد','Before booking a seat'],['لازم الطالب يشوف المسار والموعد وسعر المقعد وأي رسوم وشروط الإلغاء، ويأكد بنفسه. يتم التأكد من توفر المقعد وقت الطلب. بينكشف الحد الأدنى من البيانات لكل طرف.','Show the route, timing, seat price, fees and cancellation terms before the student confirms. Check seat availability at the point of booking. Share only the details each party needs.']]],sources:[[['منظمة العمل الدولية: قانون رقم ٨٧ لسنة ٢٠١٨','ILO: Egypt Law No. 87 of 2018'],'https://digitallabour.ilo.org/legislation/law-no-87-2018-regulating-road-passenger-transport-services-through-electronic']]},
  'payment-policy':{title:['سياسة الدفع','Payment policy'],summary:['مسودة للمراجعة قبل الإطلاق. الدفع الإلكتروني مش متاح حاليًا.','Draft for review before launch. Online payment is not active.'],blocks:[
    [['الرسوم وطريقة الدفع','Price and payment methods'],['نعرض السعر ورسوم التوصيل إن وجدت والإجمالي بالجنيه المصري قبل التأكيد. الدفع النقدي عند الاستلام أو التوصيل حسب الخدمة والعرض.','Show the price, any delivery fee and the total in Egyptian pounds before confirmation. Cash at pickup or delivery depends on the service and offer.']],
    [['المدفوعات الإلكترونية والاسترداد','Online payments and refunds'],['نختار مزود دفع مناسب في مصر ونراجعه ونختبره قبل التفعيل. حالة الطلب منفصلة عن الدفع؛ إشعار الدفع ما يعتمدش على صفحة نجاح فقط. ننشر مواعيد وقواعد الاسترداد قبل التشغيل.','Select and test an appropriate provider for Egypt before activation. Order and payment statuses are separate; a success page is not payment evidence. Publish the refund rules and timing before activation.']]],sources:[[['البنك المركزي المصري: قواعد ترخيص خدمات الدفع','Central Bank of Egypt: payment services licensing rules'],'https://www.cbe.org.eg/en/payment-systems-and-services/payment-systems-and-services-oversight/psos-and-psps-licensing-rules']]},
  ai:{title:['مساعد سهل الذكي','SAHL AI'],summary:['ميزة مخططة ولسه مش شغّالة.','Planned feature. It is not active yet.'],blocks:[[['إيه اللي هيساعدك فيه؟','What will it do?'],['يفهم البحث بالعربي أو الإنجليزي ويعرض نتائج من البيانات الفعلية فقط. مش هيأكد طلب أو حجز بدالك.','It will understand searches in Arabic or English, return only real platform results and never confirm an order or booking on your behalf.']]]},
};

type StoredPage = { key: string; titleAr: string; titleEn: string; bodyAr: string; bodyEn: string; seeded?: boolean; updatedAt: string };

/** The version the admin wrote, if there is one; the written default otherwise. */
function useStoredPage(page: string) {
  const [stored, setStored] = useState<StoredPage | null>(null);
  useEffect(() => {
    let cancelled = false;
    catalogRequest<{ page: StoredPage | null }>(`/public/pages/${page}`)
      .then((result) => !cancelled && setStored(result.page))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [page]);
  return stored;
}

export function Information({page}:{page:Info}) {
 const {locale,pick}=useLocale(); const tx=(s:Text)=>s[locale==='ar'?0:1]; const c=data[page];
 const stored = useStoredPage(page);
 const storedTitle = stored ? (locale==='ar' ? stored.titleAr : stored.titleEn) : null;
 /* A row the seed wrote is a placeholder, not an edit: the API marks it, and
    the written page wins, so nobody reads "draft for review" (owner, 22 Dec 2026). */
 const storedBody = stored && !stored.seeded ? (locale==='ar' ? stored.bodyAr : stored.bodyEn) : null;
 const isPolicy=['privacy','terms','transport-policy','payment-policy'].includes(page);
 return <><header className="page-head"><div className="container container--narrow">{isPolicy&&<Badge tone="warning" dot>{tx(['مسودة للمراجعة','Draft for review'])}</Badge>}<h1 className="page-head__title">{storedTitle ?? tx(c.title)}</h1><p className="page-head__subtitle">{storedBody ? '' : tx(c.summary)}</p></div></header><div className={`container page-body catalog ${page==='services'?'':'container--narrow'}`}>
  {page==='services'&&<div className="service-grid">{SERVICE_CATALOGUE.map(s=>{const Icon=SERVICE_ICONS[s.icon];return <article key={s.key} className="service-card"><span className="service-card__icon"><Icon/></span><h2>{pick(s.label)}</h2><p>{pick(s.description)}</p><Button variant="secondary" to={s.path} trailing={<ArrowForwardIcon size={16}/>}>{tx(['افتح الخدمة','Open service'])}</Button></article>;})}</div>}
  {storedBody?<section className="sahl-card info__block info__stored">{storedBody.split(/\n\s*\n/).filter(Boolean).map((paragraph,index)=><p key={index}>{paragraph}</p>)}</section>:null}
  {/* A page the admin has written replaces the written default; the two never
      appear together, or the reader would see the same policy twice. */}
  {!storedBody && (page==='faq'?<div className="info__faq">{c.blocks?.map(([heading,body])=><details key={heading[1]}><summary>{tx(heading)}</summary><p>{tx(body)}</p></details>)}</div>:c.blocks?.map(([heading,body])=><section className="sahl-card info__block" key={heading[1]}><h2>{tx(heading)}</h2><p>{tx(body)}</p></section>))}
  {!storedBody && c.sources?.map(([label,url])=><a key={url} className="service-card__link" href={url} target="_blank" rel="noreferrer">{tx(label)}<ArrowForwardIcon size={16}/></a>)}
  {page==='contact'&&<ContactForm/>}
  {isPolicy&&<nav className="cluster"><Button variant="ghost" to="/privacy">{tx(data.privacy.title)}</Button><Button variant="ghost" to="/terms">{tx(data.terms.title)}</Button><Button variant="ghost" to="/transport-policy">{tx(data['transport-policy'].title)}</Button><Button variant="ghost" to="/payment-policy">{tx(data['payment-policy'].title)}</Button></nav>}
 </div></>;
}
function ContactForm(){
 const {locale}=useLocale(); const tx=(s:Text)=>s[locale==='ar'?0:1];
 /* A message opened from a place page carries that place; the form is the
    only thing that says so - a general visit stays general. */
 const place=new URLSearchParams(useLocation().search).get('place');
 const [state,setState]=useState<'idle'|'submitting'|'done'|'error'|'validation'>('idle');
 const [reference,setReference]=useState<string|null>(null);
 const [message,setMessage]=useState('');
 const [problem,setProblem]=useState<string|null>(null);
 const [formKey,setFormKey]=useState(0);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  const form=e.currentTarget;
  const body:Record<string,unknown>=Object.fromEntries(new FormData(form));
  if(place)body.restaurantId=place;
  if(!body.phone)delete body.phone;
  if(String(body.message??'').trim().length<20){setProblem(tx(['الرسالة قصيرة: اكتب ٢٠ حرف على الأقل.','Too short: write at least 20 characters.']));return;}
  setProblem(null);setState('submitting');
  try{
   const answer=await catalogRequest<{reference?:string}>('/public/contact',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   setReference(answer?.reference ?? null);setState('done');
  }catch(err){setState(err instanceof ApiRequestError&&err.code==='VALIDATION_ERROR'?'validation':'error');}
 }
 if(state==='done') return <div className="sahl-card contact-done" role="status">
   <h2 className="contact-done__title">{tx(['وصلتنا رسالتك','Your message arrived'])}</h2>
   {reference&&<p className="contact-done__ref">{tx(['الرقم المرجعي','Reference'])}: <bdi><b>{reference}</b></bdi></p>}
   <p className="contact-done__note">{tx(['هنرد على الإيميل اللي كتبته. احتفظ بالرقم لو حبيت تتابع.','We will answer the email you gave. Keep the number if you want to follow up.'])}</p>
   <Button variant="secondary" onClick={()=>{setState('idle');setReference(null);setMessage('');setFormKey(k=>k+1);}}>{tx(['ابعت رسالة تانية','Send another message'])}</Button>
 </div>;
 return <form key={formKey} className="sahl-card contact-form" onSubmit={submit} noValidate>
  <div className="contact-form__row">
   <Input name="fullName" label={tx(['الاسم','Name'])} autoComplete="name" required minLength={2} maxLength={100}/>
   <Input name="email" label={tx(['البريد الإلكتروني','Email'])} type="email" autoComplete="email" required maxLength={254} dir="ltr"/>
  </div>
  <div className="contact-form__row">
   <Input name="phone" label={tx(['التليفون (اختياري)','Phone (optional)'])} type="tel" autoComplete="tel" dir="ltr" maxLength={13} placeholder="+2010…"/>
   <Select name="topic" label={tx(['نوع الرسالة','Topic'])} defaultValue="COMPLAINT">{Object.entries({COMPLAINT:['شكوى','Complaint'],GENERAL:['استفسار','Enquiry'],SUGGESTION:['اقتراح','Suggestion'],PARTNERSHIP:['شراكة','Partnership'],PRIVACY:['خصوصية','Privacy']} as const).map(([k,v])=><option key={k} value={k}>{tx(v)}</option>)}</Select>
  </div>
  <div className="contact-form__message">
   <Textarea name="message" label={tx(['رسالتك','Message'])} required minLength={20} maxLength={2000} value={message} onChange={(event)=>setMessage(event.target.value)} error={problem ?? undefined}/>
   <p className="contact-form__count">{formatNumber(message.trim().length, locale)} / {formatNumber(2000, locale)}</p>
  </div>
  <div hidden><input name="website" tabIndex={-1} autoComplete="off"/></div>
  {place&&<p className="catalog__note">{tx(['الرسالة هتوصل للمكان اللي فتحت منه الصفحة، والإدارة بتشوفها كمان.','This message goes to the place you came from, and admins can see it too.'])}</p>}
  <Button type="submit" loading={state==='submitting'}>{tx(['ابعت','Send'])}</Button>
  {(state==='error'||state==='validation')&&<p role="alert" className="contact-form__problem">{state==='validation'?tx(['راجع البيانات وطول الرسالة.','Check your details and message length.']):tx(['الرسالة ما اتسجلتش. جرّب تاني بعد شوية.','The message was not recorded. Try again later.'])}</p>}
 </form>;
}
