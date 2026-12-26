import { useEffect, useState } from 'react';
import { SafeImage } from '../../components/ui/SafeImage';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { DAY_LABELS, FURNISHING_LABELS, PROPERTY_TYPE_LABELS, SERVICE_BY_KEY, STUDY_SPOT_CATEGORY_LABELS, formatMoney, type CatalogRecord, type CatalogResults, type ServiceKey } from '@sahl/shared';
import { ArrowForwardIcon, MapPinIcon, SERVICE_ICONS } from '../../components/icons';
import { Badge, Button, Input } from '../../components/ui/primitives';
import { EmptyState, ErrorState, CardSkeletons } from '../../components/ui/patterns';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError, catalogRequest } from '../../lib/api';
import { placeLabel } from '../../lib/places';
import { imageProps } from '../../lib/image';
import { featureLabel } from '../../lib/features';
import { clock, dayLine } from '../../lib/opsText';
import { SAMPLE_NOTE, SHOW_SAMPLE_NOTE } from '../../lib/sampleNote';
import { localized, localizedName } from '../../lib/localize';
import { formatNumber } from '../../lib/format';
import { ReviewsBlock } from '../../components/reviews/ReviewsBlock';
import { VEHICLE_COLOR } from '../../lib/opsText';
import { DriverRating } from '../../components/reviews/DriverRating';
import { countLabel, type CountForms } from '../../lib/plural';
import { BookingPanel } from '../../components/booking/BookingPanel';
import { HousingPanel } from '../../components/booking/HousingPanel';
import { ResultMap } from '../../components/map/ResultMap';
import { SaveButton } from '../../components/student/SaveButton';
import { useAuth } from '../../auth/AuthContext';
import { ContactActions } from '../../components/public/ContactActions';
import { OfferChatPanel } from '../../components/booking/OfferChatPanel';
import { TripChatPanel } from '../../components/booking/TripChatPanel';

type Copy = readonly [string,string];
const KINDS:Record<string,Copy>={FOOD:['وجبات من المطاعم','Restaurant food'],STUDENT_DISCOUNT:['خصومات الطلاب','Student discounts']};
const LABELS:Record<string, Copy>={
  q:['كلمة البحث','Search term'],area:['المنطقة','Area'], start:['نقطة الانطلاق','Pickup point'],end:['الوجهة','Destination'],date:['اليوم','Date'],kind:['النوع','Type'],min:['أقل سعر (ج.م)','Minimum price (EGP)'],max:['أعلى سعر (ج.م)','Maximum price (EGP)'],rooms:['أقل عدد غرف','Minimum rooms'],seats:['المقاعد المطلوبة','Seats needed'],furnishing:['التأثيث','Furnishing'],campus:['قريب من الجامعة','Near campus'],wifi:['واي فاي','Wi-Fi'],power:['كهرباء','Power outlets'],quiet:['مكان هادي','Quiet'],filters:['حدد اللي بتدور عليه','Narrow your search'],show:['عرض النتائج','Show results'],clear:['امسح الفلاتر','Clear filters'],all:['الكل','All'],no:['لا','No'],yes:['نعم','Yes'],address:['العنوان','Address'],city:['المدينة','City'],destination:['الوجهة','Destination'],departure:['الموعد بتوقيت القاهرة','Departure, Cairo time'],available:['المقاعد المتاحة','Seats available'],vehicle:['السيارة','Vehicle'],plate:['رقم اللوحة','Plate number'],color:['لون العربية','Car colour'],verified:['تمت مراجعة التوثيق','Verification reviewed'],near:['قريب من الجامعة','Near campus'],bathrooms:['الحمامات','Bathrooms'],areaSqm:['المساحة بالمتر المربع','Area in square metres'],priceNote:['ملاحظة السعر','Price note'],category:['التصنيف','Category'],endsAt:['متاح لحد','Available until'],code:['كود الخصم','Discount code'],terms:['الشروط وطريقة الاستخدام','Terms and how to use'],pickup:['استلام','Pickup'],delivery:['توصيل','Delivery'],deliveryFee:['رسوم التوصيل','Delivery fee'],minutes:['وقت التجهيز بالدقائق','Preparation in minutes'],quantity:['الكمية المتاحة','Quantity available'],discount:['الخصم','Discount'],
  availableFrom:['متاح من','Available from'],availableUntil:['متاح لحد','Available until'],
  capacity:['بتشيل كام','Sleeps'],deposit:['التأمين','Deposit'],
  gender:['لمين','For'],cancellationPolicy:['سياسة الإلغاء','Cancellation'],
  distanceKm:['المسافة من الجامعة','Distance to campus']};
const GENDER:Record<string,Copy>={ANY:['الكل','Anyone'],MALE:['طلبة','Male students'],FEMALE:['طالبات','Female students']};
const OPTIONS = {housing:PROPERTY_TYPE_LABELS,'study-spots':STUDY_SPOT_CATEGORY_LABELS,offers:null,transport:null};
const SEARCH_PLACEHOLDER:Record<ServiceKey,Copy> = {
  housing:['ابحث باسم الشقة أو المنطقة أو أي كلمة في الوصف','Search a flat, an area or any word in the description'],
  'study-spots':['ابحث باسم المكان أو المنطقة','Search a place or an area'],
  offers:['ابحث باسم العرض أو المطعم','Search an offer or a restaurant'],
  transport:['ابحث بنقطة الانطلاق أو الوجهة','Search a pickup point or a destination'],
};
const EMPTY: Record<ServiceKey, [Copy, Copy]> = {
  transport: [['مفيش رحلات بالمواصفات دي','No rides match that'], ['جرّب يوم تاني أو شيل بعض الفلاتر، أو شوف كل الرحلات.','Try another day, drop a filter, or see every ride.']],
  housing: [['مفيش وحدات بالمواصفات دي','No homes match that'], ['جرّب تزوّد الميزانية شوية أو تشيل فلتر.','Raise the budget a little or drop a filter.']],
  'study-spots': [['مفيش أماكن بالمواصفات دي','No places match that'], ['جرّب تشيل فلتر أو تدور باسم تاني.','Drop a filter or search another name.']],
  offers: [['مفيش عروض بالمواصفات دي','No offers match that'], ['جرّب تشيل فلتر أو تدور بكلمة تانية.','Drop a filter or search another term.']],
};
/* The offers page splits the way a student shops: a meal, a drink, or a discount. */
const COUNT: Record<ServiceKey, CountForms> = {
  housing: { ar: { one: 'وحدة منشورة', two: 'وحدتين منشورتين', few: 'وحدات منشورة', many: 'وحدة منشورة' }, en: { one: 'home published', many: 'homes published' } },
  transport: { ar: { one: 'رحلة متاحة', two: 'رحلتين متاحتين', few: 'رحلات متاحة', many: 'رحلة متاحة' }, en: { one: 'ride open', many: 'rides open' } },
  'study-spots': { ar: { one: 'مكان منشور', two: 'مكانين منشورين', few: 'أماكن منشورة', many: 'مكان منشور' }, en: { one: 'place published', many: 'places published' } },
  offers: { ar: { one: 'عرض متاح', two: 'عرضين متاحين', few: 'عروض متاحة', many: 'عرض متاح' }, en: { one: 'offer open', many: 'offers open' } },
};
const UNITS: Record<ServiceKey, Copy>={housing:['في الشهر','per month'],transport:['للمقعد','per seat'],'study-spots':['للدخول','entry'],offers:['للعرض','per offer']};
const scopes: Record<ServiceKey, Copy>={housing:['سكن للإيجار','Rentals only'],transport:['مقاعد في رحلات','Seats on rides'],'study-spots':['دليل أماكن المذاكرة','Study spots directory'],offers:['الأكل والعروض','Food and student deals']};
function kindOptions(service:ServiceKey) { return service==='offers'?Object.entries(KINDS):Object.entries(OPTIONS[service]??{}).map(([k,v])=>[k,[v.ar,v.en] as Copy] as const); }

/* A trip has no gallery of its own; its one picture is the car's. The card
   already shows it, so the page must not say there are no photos
   (review, 22 Dec 2026). */
const galleryImages = (item: { images: string[]; extras: Record<string, unknown> }, service: string): string[] => {
  if (service === 'transport') {
    const photo = typeof item.extras.vehiclePhoto === 'string' ? item.extras.vehiclePhoto : null;
    return photo ? [photo] : [];
  }
  return item.images;
};

/* The facilities a listing holds, as labels for the language on screen, with
   anything empty left out. */
const features = (list: string[] | undefined, locale: 'ar' | 'en'): string[] =>
  (list ?? [])
    .map((value) => featureLabel(value, locale))
    .filter((value): value is string => value !== null);

/** A picture that failed leaves the brand's surface, not a torn icon. */
function onImageError(event: { currentTarget: HTMLImageElement }) {
  const img = event.currentTarget;
  img.style.visibility = 'hidden';
  img.parentElement?.classList.add('is-media-failed');
}

export function CatalogPage({service}:{service:ServiceKey}) {
  const {id}=useParams();
  const { state: authState } = useAuth();
  const studentName = authState.status === 'signedIn' ? authState.me.user.fullName : '';
  const signedIn = authState.status === 'signedIn';
  const {locale,t,pick}=useLocale();
  const [params,setParams]=useSearchParams();
  const tx=(v:Copy)=>v[locale==='ar'?0:1];
  const [result,setResult]=useState<CatalogResults|CatalogRecord|null>(null);
  const [failure,setFailure]=useState<ApiRequestError|null>(null);
  const [version,retry]=useState(0);
  const [loading,setLoading]=useState(true);
  /* One box, and it filters by itself: the owner asked for a single search
     field instead of the row of price, area, kind and furnishing controls
     (22 Dec 2026). The term goes to the API as `q`, which every service
     already searches across its own words. */
  const [term,setTerm]=useState(params.get('q')??'');
  /* A search someone wants again: kept on this device, with the words they
     used as its name, and applied with one tap (owner, 23 Dec 2026). */
  const [saved,setSaved]=useState<Array<{name:string;query:string}>>([]);
  useEffect(()=>{
    try{const raw=window.localStorage.getItem('sahl.savedSearches.v1');if(raw)setSaved(JSON.parse(raw));}catch{/* a broken value is ignored */}
  },[]);
  const persistSaved=(next:Array<{name:string;query:string}>)=>{setSaved(next);try{window.localStorage.setItem('sahl.savedSearches.v1',JSON.stringify(next));}catch{/* private mode keeps it in memory only */}};
  useEffect(()=>{
    const timer=setTimeout(()=>{
      const next=new URLSearchParams(params);
      const value=term.trim();
      if(value)next.set('q',value); else next.delete('q');
      next.delete('page');
      if(next.toString()!==params.toString())setParams(next);
    },350);
    return ()=>clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[term]);
  const query=params.toString();
  /* The answer that lands is the answer to the newest question, not to the one
     before it. This used to abort the request in the effect's cleanup, and a
     remount (React's development double-mount, or any quick re-render) killed
     the request that was still the current one, so the page sat on «بنجهّز
     البيانات…» for ever with no request left in flight to finish it
     (review, 25 Dec 2026). A sequence number keeps the ordering without
     throwing away work: the late answer of an old question is ignored. */
  /* The address of the answer this page needs, built from what it shows. The
     effect hangs off this string and nothing else: a detail page whose search
     parameters churn (a saved-search restore, a cleared box) asks the same
     question, so it must not ask it again — a second request for the same
     listing is how the page sat on «بنجهّز البيانات…» for ever (review,
     25 Dec 2026). */
  const answerSearch=new URLSearchParams(id?'':query); answerSearch.set('locale',locale);
  const answerUrl=`/public/catalog/${service}${id?`/${encodeURIComponent(id)}`:''}?${answerSearch}`;
  useEffect(()=>{
    setLoading(true); setResult(null); setFailure(null);
    catalogRequest<CatalogResults|CatalogRecord>(answerUrl)
      .then(r=>setResult(r))
      .catch((e:ApiRequestError)=>setFailure(e))
      .finally(()=>setLoading(false));
  },[answerUrl,version]);
  const data=result&&'items' in result?result:null;
  const item=result&&'title' in result?result:null;
  /* What a search engine reads: the list of what this page publishes, or the
     one listing it opens. The visible page and the structured data are built
     from the same rows, so they cannot disagree (owner, 23 Dec 2026). */
  /* A demo listing is a sample, not a shop's real offer: it says so on its own
     page to a crawler as well as to a reader (owner, 23 Dec 2026). */
  useEffect(()=>{
    const isDemo=Boolean(id&&String(id).startsWith('demo-'));
    let tag=document.querySelector('meta[name="robots"]') as HTMLMetaElement|null;
    if(isDemo&&!tag){tag=document.createElement('meta');tag.name='robots';tag.content='noindex,follow';document.head.appendChild(tag);}
    if(isDemo&&tag)tag.content='noindex,follow';
    return ()=>{if(isDemo&&tag)tag.remove();};
  },[id]);
  useEffect(()=>{
    const key='sahl-catalog-jsonld';
    let node=document.getElementById(key) as HTMLScriptElement|null;
    if(!node){node=document.createElement('script');node.id=key;node.type='application/ld+json';document.head.appendChild(node);}
    const site='https://sahl-ashen.vercel.app';
    const rows=data?.items??[];
    const payload=data?{
      '@context':'https://schema.org','@type':'ItemList',
      numberOfItems:rows.length,
      itemListElement:rows.slice(0,50).map((row,i)=>({'@type':'ListItem',position:i+1,url:`${site}/${service}/${row.id}`,name:row.title})),
    }:item?{
      '@context':'https://schema.org','@type':'Product',
      name:item.title,description:item.description,
      url:`${site}/${service}/${item.id}`,
      ...(item.price?{offers:{'@type':'Offer',price:String(item.price),priceCurrency:'EGP',availability:'https://schema.org/InStock'}}:{}),
    }:null;
    node.textContent=payload?JSON.stringify(payload):'';
    return ()=>{if(node)node.textContent='';};
  },[data,item,service]);
  const def=SERVICE_BY_KEY[service]; const Icon=SERVICE_ICONS[def.icon];
  const money=(r:CatalogRecord)=>r.price?formatMoney(r.price,locale):null;
  /**
   * The discount a customer reads on a card. An offer carries its own demo
   * discount; a study spot carries the platform's student discount, so the
   * student sees what they pay at the door rather than the shelf price.
   */
  /* Money is the server's to say. The card prints what the API sent, and when
     the API says there is no earlier price there is no struck-through number:
     the page used to divide the price by (1 - discount) and print the result as
     if the shop had ever asked for it (review, 23 Dec 2026). */
  const deal=(r:CatalogRecord):{chip:string;label:string;was:string|null;now:string|null}|null=>{
    const before=r.extras.originalPrice===undefined||r.extras.originalPrice===null?null:String(r.extras.originalPrice);
    const type=String(r.extras.discountType??'NONE');
    const value=Number(r.extras.discount??0);
    if(!before||type==='NONE'||!Number.isFinite(value)||value<=0)return null;
    const label=type==='PERCENTAGE'?`${new Intl.NumberFormat(locale==='ar'?'ar-EG-u-nu-latn':'en-GB',{maximumFractionDigits:2}).format(value)}%`:formatMoney(value.toFixed(2),locale);
    return {chip:tx(['خصم','Discount']),label,was:formatMoney(before,locale),now:r.price?formatMoney(r.price,locale):null};
  };
  const title=(r:CatalogRecord)=>service==='transport'?`${placeLabel(r.title,locale)} ${locale==='ar'?'إلى':'to'} ${placeLabel(String(r.extras.destination ?? ''),locale)}`:localizedName(r.title,r.titleEn,locale);
  const itemKind=(r:CatalogRecord)=>kindOptions(service).find(([k])=>k===r.kind)?.[1];
  const dt=new Intl.DateTimeFormat(locale==='ar'?'ar-EG-u-nu-latn':'en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Cairo'});
  function flipPage(page:number) {const next=new URLSearchParams(params);next.set('page',String(page));setParams(next);window.scrollTo({top:0,behavior:'auto'});}
  return <>
    <header className="page-head"><div className="container"><span className="eyebrow">{tx(scopes[service])}</span><h1 className="page-head__title" data-reveal>{item?title(item):pick(def.label)}</h1><p className="page-head__subtitle">{item?(locale==='en'?item.descriptionEn||item.description:item.description)||'':pick(def.description)}</p></div></header>
    <div className="container page-body catalog">
      {!id&&(service==='housing'||service==='offers'||service==='study-spots')&&<div className="catalog__sort">
        <label htmlFor="catalog-sort">{tx(['الترتيب','Sort'])}</label>
        <select
          id="catalog-sort"
          value={params.get('sort')??'new'}
          onChange={(event)=>{const next=new URLSearchParams(params);next.set('sort',event.target.value);next.delete('page');setParams(next);}}
        >
          <option value="new">{tx(['الأحدث','Newest'])}</option>
          <option value="cheap">{tx(['الأرخص','Cheapest'])}</option>
          {service==='housing'&&<option value="near">{tx(['الأقرب للكلية','Closest to campus'])}</option>}
        </select>
        {/* A rating bar: only the places people rated at least this well. */}
        <label htmlFor="catalog-rating">{tx(['التقييم','Rating'])}</label>
        <select
          id="catalog-rating"
          value={params.get('minRating')??''}
          onChange={(event)=>{const next=new URLSearchParams(params);if(event.target.value)next.set('minRating',event.target.value);else next.delete('minRating');next.delete('page');setParams(next);}}
        >
          <option value="">{tx(['أي تقييم','Any rating'])}</option>
          <option value="4.5">{tx(['★ ٤.٥ وأعلى','★ 4.5 and up'])}</option>
          <option value="4">{tx(['★ ٤ وأعلى','★ 4 and up'])}</option>
          <option value="3">{tx(['★ ٣ وأعلى','★ 3 and up'])}</option>
        </select>
      </div>}
      {!id&&(service==='housing'||service==='offers'||service==='study-spots'||service==='transport')&&(
        <div className="catalog__saved">
          <button
            type="button"
            className="catalog__savedsave"
            onClick={()=>{
              const query=params.toString();
              if(!query)return;
              const sortWord:Record<string,Copy>={new:['الأحدث','newest'],cheap:['الأرخص','cheapest'],near:['الأقرب للكلية','closest']};
              const sort=params.get('sort');
              const words=[params.get('q'),params.get('area'),params.get('min')&&`≥${params.get('min')}`,params.get('max')&&`≤${params.get('max')}`,sort?tx(sortWord[sort]??[sort,sort]):null].filter(Boolean).join(' · ');
              const name=words||tx(['بحث محفوظ','Saved search']);
              const next=[{name,query},...saved.filter((row)=>row.query!==query)].slice(0,8);
              persistSaved(next);
            }}
          >
            {tx(['احفظ البحث','Save this search'])}
          </button>
          {saved.length>0&&(
            <ul className="catalog__savedlist">
              {saved.map((row)=>(
                <li key={row.query}>
                  <button type="button" className="catalog__savedchip" onClick={()=>setParams(new URLSearchParams(row.query))}>{row.name}</button>
                  <button type="button" className="catalog__saveddrop" aria-label={tx(['شيل البحث','Remove this search'])} onClick={()=>persistSaved(saved.filter((item)=>item.query!==row.query))}>×</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!id&&<form className="catalog__search" role="search" onSubmit={(event)=>event.preventDefault()} noValidate>
        <Input
          name="q"
          type="search"
          label={tx(['ابحث في سهل','Search SAHL'])}
          placeholder={tx(SEARCH_PLACEHOLDER[service])}
          value={term}
          onChange={(event)=>setTerm(event.target.value)}
          maxLength={100}
          leading={<svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="6.5" stroke="currentColor" strokeWidth="1.7" /><path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>}
          trailing={term?<button type="button" className="catalog__searchclear" aria-label={tx(['امسح البحث','Clear the search'])} onClick={()=>setTerm('')}>×</button>:undefined}
        />
        {term.trim().length>0&&!loading&&<p className="catalog__searchstate">{tx(['بندوّر على','Looking for'])} «{term.trim()}»</p>}
      </form>}
      {id&&<p className="catalog__back"><Link to={def.path}>{locale==='ar'?'→':'←'} {tx(['ارجع للقائمة','Back to results'])}</Link></p>}
      {loading&&<CardSkeletons count={6} label={t('state.loading')}/>}
      {!loading&&failure&&(failure.code==='NOT_FOUND'?<EmptyState title={tx(['النتيجة مش متاحة','This listing is not available'])} body={tx(['ممكن تكون اتشالت أو انتهت.','It may have been removed or expired.'])}/>:<ErrorState
        /* A dead network, a server that fell over and a filter that excludes
           everything are three different answers; telling them all "connection
           problem" sends the person to check their wifi for our fault
           (review, 23 Dec 2026). */
        title={
          failure.code==='VALIDATION_ERROR'?tx(['راجع الفلاتر','Check your filters'])
          :failure.code==='DATABASE_NOT_CONFIGURED'?t('state.notConfiguredTitle')
          :failure.code==='NETWORK'?tx(['مفيش اتصال بالإنترنت','No connection'])
          :failure.status>=500?tx(['الخدمة مش متاحة دلوقتي','The service is down right now'])
          :t('state.errorTitle')
        }
        body={
          failure.code==='DATABASE_NOT_CONFIGURED'?t('state.notConfiguredBody')
          :failure.code==='VALIDATION_ERROR'?tx(['راجع النطاق والقيم اللي كتبتها.','Check the range and values you entered.'])
          :failure.code==='NETWORK'?tx(['اتأكد من الشبكة عندك وجرّب تاني.','Check your connection and try again.'])
          :failure.status>=500?tx(['المشكلة عندنا مش عندك. جرّب تاني بعد لحظات، ولو فضلت كلّمنا.','The fault is on our side. Try again in a moment, and tell us if it keeps happening.'])
          :t('state.errorBody')
        }
        retryLabel={t('state.retry')} onRetry={()=>retry(v=>v+1)}/>)}
      {!id&&SHOW_SAMPLE_NOTE&&<p className="catalog__sample">{tx([SAMPLE_NOTE.ar, SAMPLE_NOTE.en])}</p>}
      {!loading&&data&&data.items.length>0&&<p className="catalog__count"><b>{formatNumber(data.total ?? data.items.length, locale)}</b> {countLabel(data.total ?? data.items.length, COUNT[service], locale)}</p>}
      {!loading&&data&&(data.items.length?<div className="catalog__cards">{data.items.map((r,index)=><Link key={r.id} to={`${def.path}/${r.id}`} className={`catalog__tile result-card${r.images[0]?'':' result-card--notext'}`} data-reveal style={{['--d' as string]:`${index*45}ms`}}>{service==='transport'?<span className="result-card__transporthead">{typeof r.extras.vehiclePhoto==='string'&&r.extras.vehiclePhoto?<img {...imageProps(r.extras.vehiclePhoto)} alt="" loading={index<2?'eager':'lazy'} fetchPriority={index===0?'high':'auto'} decoding="async" className="result-card__media" onError={onImageError}/>:null}<span className="result-card__route"><span className="result-card__routefrom">{placeLabel(r.title,locale)}</span><span className="result-card__routearrow" aria-hidden="true">{locale==='ar'?'←':'→'}</span><span className="result-card__routeto">{placeLabel(String(r.extras.destination ?? ''),locale)}</span>{r.extras.departure?<span className="result-card__routetime">{new Intl.DateTimeFormat(locale==='ar'?'ar-EG-u-nu-latn':'en-GB',{weekday:'short',hour:'2-digit',minute:'2-digit',timeZone:'Africa/Cairo'}).format(new Date(String(r.extras.departure)))}</span>:null}</span></span>:r.images[0]?<span className="result-card__mediawrap"><img {...imageProps(r.images[0])} alt="" loading="lazy" decoding="async" className="result-card__media" onError={onImageError}/>{deal(r)&&<span className="result-card__dealbadge">{deal(r)!.label}</span>}</span>:null}<div className="result-card__body">{itemKind(r)&&<span className="result-card__type">{tx(itemKind(r)!)}</span>}<h2 className="result-card__title">{title(r)}</h2>{r.area&&<p className="result-card__meta"><MapPinIcon size={15}/>{placeLabel(r.area,locale)}</p>}{r.provider&&<p className="result-card__meta">{localizedName(r.provider,r.providerEn,locale)}</p>}{r.rating&&<p className="result-card__rating"><span aria-hidden="true">★</span> {new Intl.NumberFormat(locale==='ar'?'ar-EG-u-nu-latn':'en-GB',{maximumFractionDigits:1}).format(r.rating.average)} <span className="result-card__ratingcount">({formatNumber(r.rating.count, locale)})</span></p>}{service==='transport'&&r.extras.available!==undefined&&<p className="result-card__meta">{tx(['مقاعد فاضية','seats left'])}: {formatNumber(Number(r.extras.available), locale)}</p>}{money(r)&&<span className="result-card__pricerow"><span className="result-card__price">{money(r)}</span><span className="result-card__unit">{tx(UNITS[service])}</span></span>}{deal(r)&&!r.images[0]&&<span className="result-card__deal"><span className="result-card__dealchip">{deal(r)!.chip} {deal(r)!.label}</span>{deal(r)!.was!==null&&<s className="result-card__was">{deal(r)!.was}</s>}{deal(r)!.now!==null&&<span className="result-card__studentprice">{deal(r)!.now}</span>}</span>}<span className="service-card__link">{tx(['التفاصيل','Details'])}<ArrowForwardIcon size={15}/></span></div></Link>)}</div>:<EmptyState icon={<Icon size={27}/>} title={tx(EMPTY[service][0])} body={tx(EMPTY[service][1])}/>)}
      {!id&&service==='housing'&&data&&data.items.length>0&&(
        <ResultMap
          height={240}
          points={data.items
            .filter((r)=>typeof r.extras.lat==='number'&&typeof r.extras.lng==='number')
            .map((r)=>({ id:r.id, title:title(r), lat:Number(r.extras.lat), lng:Number(r.extras.lng), price:money(r), to:`/housing/${r.id}` }))}
        />
      )}
      {/* The map follows the results on a phone: it used to take the whole
          screen before the first home (review, 23 Dec 2026). */}
      {data&&(data.page>1||data.hasMore)&&<nav className="cluster" aria-label={tx(['صفحات النتائج','Result pages'])}>{data.page>1&&<Button variant="secondary" onClick={()=>flipPage(data.page-1)}>{tx(['السابق','Previous'])}</Button>}{data.hasMore&&<Button onClick={()=>flipPage(data.page+1)}>{tx(['التالي','Next'])}</Button>}</nav>}
      {item&&<article className="catalog__detail sahl-card">
        <div className="detail-col detail-col--main">
        {/* No photo is a small line, not a grey box the height of the screen:
            an empty frame said "this page is broken" louder than the trip
            itself (owner, 25 Dec 2026). */}
        {galleryImages(item, service).length > 0
          ? <Gallery images={galleryImages(item, service)} title={title(item)} label={tx(['صور المكان','Photos'])} emptyLabel={service==='transport'?tx(['مفيش صورة للعربية','No photo of the car']):tx(['مفيش صور لسه','No photos yet'])} hidePlate={service==='transport'} plateNote={tx(['اللوحة متغطية','Plate covered'])} />
          : <p className="detail-head__nophoto">
              {service === 'transport'
                ? tx(['السواق ماضافش صورة للعربية', 'The driver has not added a photo of the car'])
                : tx(['مفيش صور للوحدة دي لسه', 'No photos of this place yet'])}
            </p>}
        <div className="detail-head">
          <h2 className="detail-head__title">{title(item)}</h2>
          <div className="detail-head__meta">{item.area&&<span><MapPinIcon size={15}/>{placeLabel(item.area,locale)}</span>}{itemKind(item)&&<Badge>{tx(itemKind(item)!)}</Badge>}{item.extras.verified===true&&<Badge tone="success">{tx(['موثّق','Verified'])}</Badge>}{item.provider&&<span className="detail-head__driver">{typeof item.extras.driverPhoto==='string'&&item.extras.driverPhoto?<SafeImage src={item.extras.driverPhoto} alt="" />:null}<Badge>{localized(item.provider,item.providerEn,locale)}</Badge>{typeof item.extras.driverId==='string'&&item.extras.driverId?<DriverRating driverId={item.extras.driverId}/>:null}</span>}</div>
          {money(item)&&<p className="detail-head__price">{money(item)}<span className="detail-head__unit">{service==='housing'?t('units.perMonth'):service==='transport'?t('units.perSeat'):''}</span></p>}
          {deal(item)&&<p className="result-card__deal">{deal(item)!.chip} {deal(item)!.label}{deal(item)!.was!==null&&<s className="result-card__was">{deal(item)!.was}</s>}{deal(item)!.now!==null&&<span className="result-card__studentprice">{deal(item)!.now}</span>}</p>}
          {/* The way in sat at the bottom of the page, under the photos, the
              facts and the reviews: a signed-out visitor read the whole page
              before learning he had to sign in (review, 23 Dec 2026). */}
          {service==='transport'&&<TripChatPanel tripId={String(item.id)} driverName={item.provider?localized(item.provider,item.providerEn,locale):null} />}
          {service==='offers'&&<OfferChatPanel offerId={String(item.id)} shopName={item.provider?localized(item.provider,item.providerEn,locale):null} />}
          {service==='transport'&&<RideSafetyRow item={item} locale={locale} />}
          {(service==='transport'||item.kind==='FOOD')&&<DetailBookBar price={money(item)} unit={service==='transport'?tx(UNITS.transport):tx(UNITS.offers)} ride={service==='transport'} />}
          {(service==='transport'||item.kind==='FOOD')&&(
            <ContactActions
              whatsapp={(item.extras.whatsapp as string|null|undefined) ?? null}
              phone={(item.extras.phone as string|null|undefined) ?? null}
              who={service === 'transport' ? 'driver' : item.kind === 'FOOD' ? 'shop' : 'owner'}
              contactName={localizedName(item.provider, item.providerEn, locale) || title(item)}
              contactNote={tx(['من سهل', 'From SAHL'])}
              message={contactMessage(item, studentName, locale)}
            />
          )}
          {id&&(() => {
            /* The market, said plainly: a price well above the median of the
               same route or the same area gets a warning and a cheaper door
               (owner, 25 Dec 2026). */
            const check = item.extras.priceCheck as
              | { high: boolean; median: number; cheaper: { id: string; title: string; price: number } | null }
              | undefined;
            if (!check?.high) return null;
            return (
              <div className="price-warn">
                <p className="price-warn__title">{tx(['السعر ده عالي على السوق', 'This price is high for the market'])}</p>
                <p className="price-warn__body">
                  {tx([
                    `الوسيط في سهل لنفس ${service === 'transport' ? 'الخط' : 'المنطقة'} حوالي ${formatMoney(String(check.median), locale)} — يعني السعر ده أغلى من المعتاد بنحو ${formatNumber(Math.round((Number(item.price) / check.median) * 10) / 10, locale)} أضعاف.`,
                    `The median on SAHL for the same ${service === 'transport' ? 'route' : 'area'} is about ${formatMoney(String(check.median), locale)} — that makes this about ${formatNumber(Math.round((Number(item.price) / check.median) * 10) / 10, locale)} times the usual price.`,
                  ])}
                </p>
                {check.cheaper && (
                  <Link className="price-warn__alt" to={`/${service}/${check.cheaper.id}`}>
                    {tx(['شوف بديل أرخص', 'See a cheaper one'])}: {check.cheaper.title} · {formatMoney(String(check.cheaper.price), locale)}
                  </Link>
                )}
              </div>
            );
          })()}
          {service==='study-spots'&&id&&(
            <div className="pass-cta">
              <p>{tx(['مفيش حجز ولا مقعد محفوظ: خد كارت خصم طالب بكود، ووريه عند المحاسبة.', 'No booking and no seat held: take a student discount card with a code and show it at the counter.'])}</p>
              <Button to={`/study-spots/${item.id}/pass`}>{tx(['اطلع كارت الخصم', 'Get the discount card'])}</Button>
            </div>
          )}
          {item.kind==='FOOD'&&(
            <p className="detail-note">
              {tx([
                'سهل بيوصّل طلبك للمطعم — الموقع غير مسؤول عن تأخير الطلبات، والتأخير بيرجع للمطعم.',
                'SAHL passes your order to the kitchen — the site is not responsible for a late order; that is the shop’s.',
              ])}
            </p>
          )}
          {/* A deposit sent over WhatsApp to a number on a listing is gone the
              moment it is sent: no order, no receipt, no one to ask (owner,
              25 Dec 2026). */}
          {service==='housing'&&(
            <p className="detail-note detail-note--warn">
              {tx([
                'متدفعش عربون ولا أي مبلغ على واتساب أو كاش قبل ما تشوف المكان. احجز المعاينة من سهل الأول، والدفع يبقى بإيصال.',
                'Do not send a deposit, or any money, over WhatsApp or in cash before you have seen the place. Book the viewing on SAHL first, and pay against a receipt.',
              ])}
            </p>
          )}
        </div>
        <dl className="catalog__facts">{Object.entries(item.extras as Record<string, string|number|boolean|null>).filter(([k,v])=>v!==null&&!!LABELS[k]&&k!=='discount'&&k!=='verified'&&k!=='cancellationPolicy'&&(item.kind==='FOOD'||!['pickup','delivery','deliveryFee','minutes','quantity'].includes(k))).map(([k,v])=><div key={k}><dt>{tx(LABELS[k]!)}</dt><dd>{typeof v==='boolean'?tx(LABELS[v?'yes':'no']!):/^(departure|endsAt)$/.test(k)&&typeof v==='string'?<bdi>{dayLine(v,locale)} · {clock(v,locale).time} {clock(v,locale).meridiem}</bdi>:/^(availableFrom|availableUntil)$/.test(k)&&typeof v==='string'?<bdi>{dayLine(`${v}T09:00:00Z`,locale)}</bdi>:k==='deposit'&&typeof v==='string'?<bdi>{formatMoney(v,locale)}</bdi>:k==='furnishing'&&typeof v==='string'?pick(FURNISHING_LABELS[v]??{ar:v,en:v}):k==='color'&&typeof v==='string'?(VEHICLE_COLOR[v]?.[locale==='ar'?0:1]??v):(k==='city'||k==='area')&&typeof v==='string'?placeLabel(v,locale):k==='gender'&&typeof v==='string'?tx(GENDER[v]??([v,v] as Copy)):k==='deliveryFee'&&typeof v==='string'?formatMoney(v,locale):k==='distanceKm'&&typeof v==='number'?<bdi>{formatNumber(v,locale)} {tx(['كم','km'])}</bdi>:v}</dd></div>)}
        {Boolean(item.extras.discount)&&<div><dt>{tx(LABELS.discount!)}</dt><dd>{item.extras.discountType==='PERCENTAGE'?`${String(item.extras.discount)}%`:formatMoney(String(item.extras.discount),locale)}</dd></div>}</dl>
        {service==='housing'&&id&&(
          <div className="detail-extras">
            {Array.isArray(item.extras.billsIncluded)&&(item.extras.billsIncluded as string[]).length>0&&(
              <div><h3>{tx(['الفواتير شاملة','Rent covers'])}</h3><ul className="detail-chips">{(item.extras.billsIncluded as string[]).map(x=><li key={x}>{x}</li>)}</ul></div>
            )}
            {Array.isArray(item.extras.houseRules)&&(item.extras.houseRules as string[]).length>0&&(
              <div><h3>{tx(['قواعد المكان','House rules'])}</h3><ul className="detail-chips">{(item.extras.houseRules as string[]).map(x=><li key={x}>{x}</li>)}</ul></div>
            )}
            {Array.isArray(item.extras.blockedDates)&&(item.extras.blockedDates as string[]).length>0&&(
              <div><h3>{tx(['أيام مش متاحة للمعاينة','Days not shown'])}</h3><p className="detail-extras__note">{(item.extras.blockedDates as string[]).map(d=>dt.format(new Date(d))).join(' · ')}</p></div>
            )}
          </div>
        )}
        {features(item.features,locale).length?<ul className="cluster">{features(item.features,locale).map(x=><li key={x}><Badge tone="success">{x}</Badge></li>)}</ul>:null}
        {item.hours?.length?<div><h2>{tx(['مواعيد العمل','Opening hours'])}</h2><dl className="catalog__facts">{item.hours.map(x=><div key={x.day}><dt>{pick(DAY_LABELS[x.day]??{ar:x.day,en:x.day})}</dt><dd dir="auto">{x.isClosed?tx(['مغلق','Closed']):`${minute(x.opensMinute)} – ${minute(x.closesMinute)}`}</dd></div>)}</dl></div>:null}
        {item.coordinates&&<a className="service-card__link" href={`https://www.openstreetmap.org/?mlat=${encodeURIComponent(item.coordinates[0])}&mlon=${encodeURIComponent(item.coordinates[1])}`} target="_blank" rel="noreferrer">{tx(['اعرض موقع المكان على الخريطة','Open location on the map'])}</a>}
        {id&&<ReviewsBlock service={service} targetId={id}/>}
        {id&&<div className="detail-save"><SaveButton targetType={service==='housing'?'PROPERTY':service==='transport'?'TRIP':service==='offers'?'OFFER':'STUDY_SPOT'} targetId={String(id)} /></div>}
        </div>
        <div className="detail-col detail-col--side">
          {/* A guest gets no booking panel, and on a wide screen that left the
              sidebar empty beside the listing. The price and the way in are
              what a booking site shows a visitor who is not signed in. */}
          {!signedIn && (service === 'transport' || service === 'housing' || item.kind === 'FOOD') && (
            <div className="detail-guestbook">
              {money(item) && (
                <p className="detail-guestbook__price">
                  {money(item)}
                  <span className="detail-head__unit">
                    {service === 'housing' ? t('units.perMonth') : service === 'transport' ? t('units.perSeat') : ''}
                  </span>
                </p>
              )}
              <Button to="/login">{tx(['سجّل دخولك تحجز', 'Sign in to book'])}</Button>
              <p className="detail-guestbook__note">
                {tx(['الحجز بيحتاج حساب موثّق بكود الجامعة.', 'Booking needs a verified account.'])}
              </p>
            </div>
          )}        {service==='housing'&&id&&<HousingPanel propertyId={id} slots={(item.extras.viewingSlots as Array<{id:string;startsAt:string}>|undefined) ?? []} whatsapp={(item.extras.whatsapp as string|null|undefined) ?? null} ownerName={item.provider?localized(item.provider,item.providerEn,locale):null}/>}
        {/* A housing page has one panel: viewing or renting are the same request
            with a different intent, so HousingPanel owns both. */}
        {(service==='transport'||item.kind==='FOOD')&&<BookingPanel
          mode={service==='transport'?'ride':'order'}
          targetId={item.id}
          price={item.price ?? null}
          unit={service==='housing'?tx(UNITS.housing):service==='transport'?tx(UNITS.transport):tx(UNITS.offers)}
          deliveryEnabled={item.extras.delivery===true}
          pickupEnabled={item.extras.pickup!==false}
          deliveryFee={item.extras.deliveryFee?String(item.extras.deliveryFee):null}
        />}
        </div>
      </article>}
    </div>
  </>;
}
/** The photos, one big and the rest as thumbnails under it. A listing with a
 *  single photo shows just the photo, with no empty frame beside it. */
function Gallery({images,title,label,emptyLabel,hidePlate,plateNote}:{images:string[];title:string;label:string;emptyLabel:string;hidePlate?:boolean;plateNote?:string}) {
  const [active,setActive]=useState(0);
  /* A picture that will not load is not a picture: it is replaced by a block in
     the brand's colour, at the same size, with no broken icon and no empty
     frame. The cover is the last thing tried, so a page never says "no photos"
     about a listing whose card is showing one (owner, 23 Dec 2026). */
  const [dead,setDead]=useState<string[]>([]);
  const [coverDead,setCoverDead]=useState(false);
  const cover=images[0];
  const usable=images.filter((url)=>!dead.includes(url));
  if(usable.length===0){
    return <div className="detail-gallery">
      {cover&&!coverDead?(
        <div className="detail-gallery__main">
          <img {...imageProps(cover,[640,960],'(min-width: 900px) 62vw, 100vw')} alt={title} loading="eager" decoding="async" onError={()=>setCoverDead(true)}/>
          {hidePlate&&<span className="detail-gallery__plate" aria-hidden="true"><span>{plateNote}</span></span>}
        </div>
      ):(
        <div className="detail-gallery__main detail-gallery__main--empty" role="img" aria-label={label}>
          <span>{emptyLabel}</span>
        </div>
      )}
    </div>;
  }
  const current=usable[Math.min(active,usable.length-1)] ?? usable[0]!;
  const fail=(url:string)=>setDead((prev)=>(prev.includes(url)?prev:[...prev,url]));
  return <div className="detail-gallery">
    <div className="detail-gallery__main">
      <img {...imageProps(current,[640,960],'(min-width: 900px) 62vw, 100vw')} alt={title} loading="eager" decoding="async" onError={()=>fail(current)}/>
      {/* The plate under the picture is masked in the text. A photo that shows
          it in full gives away the one thing the mask hides (owner, 25 Dec
          2026). */}
      {hidePlate&&<span className="detail-gallery__plate" aria-hidden="true"><span>{plateNote}</span></span>}
    </div>
    {usable.length>1&&<ul className="detail-gallery__thumbs" aria-label={label}>{usable.map((u,i)=><li key={`${u}-${i}`}><button type="button" className={i===active?'is-active':''} aria-pressed={i===active} onClick={()=>setActive(i)}><img {...imageProps(u,[640],'120px')} alt="" loading="lazy" decoding="async" onError={()=>fail(u)}/></button></li>)}</ul>}
  </div>;
}

function minute(n:number) {return `${Math.floor(n/60).toString().padStart(2,'0')}:${(n%60).toString().padStart(2,'0')}`;}

/**
 * The WhatsApp message, written before the student leaves the page: who they
 * are, what they want and what it costs. The shop reads an order instead of
 * "hi" (owner, 25 Dec 2026).
 */
function contactMessage(item: CatalogRecord, name: string, locale: 'ar' | 'en'): string {
  const ar = locale === 'ar';
  const who = name.trim() ? name.trim() : ar ? 'طالب من سهل' : 'a SAHL student';
  const price = item.price ? formatMoney(item.price, locale) : '';
  if (item.kind === 'RIDE') {
    const when = item.extras.departure ? new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Africa/Cairo' }).format(new Date(String(item.extras.departure))) : '';
    return ar
      ? `أهلاً، أنا ${who} من سهل. عايز أحجز مقعد على رحلة ${item.title} إلى ${String(item.extras.destination ?? '')}${when ? ` يوم ${when}` : ''}${price ? ` بسعر ${price} للمقعد` : ''}.`
      : `Hello, I am ${who} from SAHL. I would like a seat on the ${item.title} to ${String(item.extras.destination ?? '')} ride${when ? ` on ${when}` : ''}${price ? `, at ${price} per seat` : ''}.`;
  }
  const code = String(item.id).slice(-6).toUpperCase();
  return ar
    ? `أهلاً، أنا ${who} من سهل. عايز أطلب: ${item.title}${price ? ` بسعر ${price}` : ''}. كود العرض: ${code}.`
    : `Hello, I am ${who} from SAHL. I would like to order: ${item.title}${price ? ` at ${price}` : ''}. Offer code: ${code}.`;
}

/**
 * Two things a student on a ride needs and had nowhere to find: a way to send
 * the ride to someone who knows where they are, and a way to call for help
 * without hunting for a number (owner, 25 Dec 2026).
 */
function RideSafetyRow({ item, locale }: { item: CatalogRecord; locale: 'ar' | 'en' }) {
  const ar = locale === 'ar';
  const when = item.extras.departure
    ? new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Africa/Cairo' }).format(new Date(String(item.extras.departure)))
    : '';
  const route = `${item.title} ${ar ? 'إلى' : 'to'} ${String(item.extras.destination ?? '')}`;
  const text = ar
    ? `أنا راكب رحلة ${route}${when ? ` يوم ${when}` : ''} على سهل. لو محتاج تعرف مكاني، كلّم السواق أو كلّم سهل.`
    : `I am on the ${route} ride${when ? ` on ${when}` : ''} on SAHL. If you need to know where I am, call the driver or call SAHL.`;
  const share = typeof window === 'undefined' ? '' : `https://wa.me/?text=${encodeURIComponent(`${text} ${window.location.origin}${window.location.pathname}`)}`;
  return (
    <div className="ride-safety">
      <a className="ride-safety__btn" href={share} target="_blank" rel="noreferrer noopener">
        {ar ? 'شارك الرحلة على واتساب' : 'Share the ride on WhatsApp'}
      </a>
      <a className="ride-safety__btn ride-safety__btn--sos" href="tel:122">
        <b>SOS</b> {ar ? 'طوارئ ١٢٢' : 'Emergency 122'}
      </a>
    </div>
  );
}

/** Price and the way in, at the top of the page. Signed out, it says so here
 *  and offers the door; signed in, it takes the person to the form. */
function DetailBookBar({ price, unit, ride }: { price: string | null; unit: string; ride: boolean }) {
  const { locale } = useLocale();
  const { state } = useAuth();
  const ar = locale === 'ar';
  const next = encodeURIComponent(window.location.pathname);
  const go = () => document.getElementById('booking-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <div className="detail-bookbar">
      {price && <p className="detail-bookbar__price">{price}<span className="detail-bookbar__unit">{unit}</span></p>}
      {state.status === 'signedIn' ? (
        <Button onClick={go}>{ar ? (ride ? 'احجز مقعد' : 'اطلب الأكلة') : ride ? 'Book a seat' : 'Order the meal'}</Button>
      ) : (
        <>
          <p className="detail-bookbar__note">
            {ar ? 'سجّل دخولك الأول عشان تحجز — الطلب بيتبعت باسم حسابك.' : 'Sign in first to book. The request is sent from your account.'}
          </p>
          <div className="detail-bookbar__actions">
            <Button to={`/login?next=${next}`}>{ar ? 'دخول' : 'Sign in'}</Button>
            <Button variant="secondary" to="/register">{ar ? 'افتح حساب' : 'Create account'}</Button>
          </div>
        </>
      )}
    </div>
  );
}
