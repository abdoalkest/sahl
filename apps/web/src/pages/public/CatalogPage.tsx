import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { DAY_LABELS, FURNISHING_LABELS, PROPERTY_TYPE_LABELS, SERVICE_BY_KEY, STUDY_SPOT_CATEGORY_LABELS, formatMoney, type CatalogRecord, type CatalogResults, type ServiceKey } from '@sahl/shared';
import { ArrowForwardIcon, MapPinIcon, SERVICE_ICONS } from '../../components/icons';
import { Badge, Button, Checkbox, Input, Select } from '../../components/ui/primitives';
import { EmptyState, ErrorState, CardSkeletons } from '../../components/ui/patterns';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError, catalogRequest } from '../../lib/api';
import { placeLabel } from '../../lib/places';
import { imageProps } from '../../lib/image';
import { localized } from '../../lib/localize';
import { formatNumber } from '../../lib/format';
import { ReviewsBlock } from '../../components/reviews/ReviewsBlock';
import { VEHICLE_COLOR } from '../../lib/opsText';
import { DriverRating } from '../../components/reviews/DriverRating';
import { countLabel, type CountForms } from '../../lib/plural';
import { BookingPanel } from '../../components/booking/BookingPanel';
import { STUDENT_DISCOUNT_PERCENT } from '../../lib/studentDiscount';
import { HousingPanel } from '../../components/booking/HousingPanel';

type Copy = readonly [string,string];
const KINDS:Record<string,Copy>={FOOD:['وجبات من المطاعم','Restaurant food'],STUDENT_DISCOUNT:['خصومات الطلاب','Student discounts']};
const LABELS:Record<string, Copy>={
  q:['كلمة البحث','Search term'],area:['المنطقة','Area'], start:['نقطة الانطلاق','Pickup point'],end:['الوجهة','Destination'],date:['اليوم','Date'],kind:['النوع','Type'],min:['أقل سعر (ج.م)','Minimum price (EGP)'],max:['أعلى سعر (ج.م)','Maximum price (EGP)'],rooms:['أقل عدد غرف','Minimum rooms'],seats:['المقاعد المطلوبة','Seats needed'],furnishing:['التأثيث','Furnishing'],campus:['قريب من الجامعة','Near campus'],wifi:['واي فاي','Wi-Fi'],power:['كهرباء','Power outlets'],quiet:['مكان هادي','Quiet'],filters:['حدد اللي بتدور عليه','Narrow your search'],show:['عرض النتائج','Show results'],clear:['امسح الفلاتر','Clear filters'],all:['الكل','All'],no:['لا','No'],yes:['نعم','Yes'],address:['العنوان','Address'],city:['المدينة','City'],destination:['الوجهة','Destination'],departure:['الموعد بتوقيت القاهرة','Departure, Cairo time'],available:['المقاعد المتاحة','Seats available'],vehicle:['السيارة','Vehicle'],plate:['رقم اللوحة','Plate number'],color:['لون العربية','Car colour'],verified:['تمت مراجعة التوثيق','Verification reviewed'],near:['قريب من الجامعة','Near campus'],bathrooms:['الحمامات','Bathrooms'],areaSqm:['المساحة بالمتر المربع','Area in square metres'],priceNote:['ملاحظة السعر','Price note'],category:['التصنيف','Category'],endsAt:['متاح لحد','Available until'],code:['كود الخصم','Discount code'],terms:['الشروط وطريقة الاستخدام','Terms and how to use'],pickup:['استلام','Pickup'],delivery:['توصيل','Delivery'],deliveryFee:['رسوم التوصيل','Delivery fee'],minutes:['وقت التجهيز بالدقائق','Preparation in minutes'],quantity:['الكمية المتاحة','Quantity available'],discount:['الخصم','Discount']};
const OPTIONS = {housing:PROPERTY_TYPE_LABELS,'study-spots':STUDY_SPOT_CATEGORY_LABELS,offers:null,transport:null};
const SEARCH_KEYS:Record<ServiceKey,string[]> = {housing:['q','area','min','max','kind','furnishing','rooms'],'study-spots':['q','area','kind','max'],offers:['q','area','kind','min','max'],transport:['q','start','end','date','seats','max']};
const BOOLEAN_KEYS:Partial<Record<ServiceKey,string[]>> = {housing:['campus'],'study-spots':['campus','wifi','power','quiet']};
const EMPTY: Record<ServiceKey, [Copy, Copy]> = {
  transport: [['مفيش رحلات بالمواصفات دي','No rides match that'], ['جرّب يوم تاني أو شيل بعض الفلاتر، أو شوف كل الرحلات.','Try another day, drop a filter, or see every ride.']],
  housing: [['مفيش وحدات بالمواصفات دي','No homes match that'], ['جرّب تزوّد الميزانية شوية أو تشيل فلتر.','Raise the budget a little or drop a filter.']],
  'study-spots': [['مفيش أماكن بالمواصفات دي','No places match that'], ['جرّب تشيل فلتر أو تدور باسم تاني.','Drop a filter or search another name.']],
  offers: [['مفيش عروض بالمواصفات دي','No offers match that'], ['جرّب تشيل فلتر أو تدور بكلمة تانية.','Drop a filter or search another term.']],
};
/* The offers page splits the way a student shops: a meal, a drink, or a discount. */
const OFFER_TABS: { label: Copy; kind?: string; category?: string }[] = [
  { label: ['كل العروض', 'All offers'] },
  { label: ['أكل', 'Food'], kind: 'FOOD', category: 'meals' },
  { label: ['مشروبات وعصائر', 'Drinks'], category: 'drinks' },
  { label: ['خصومات الطلاب', 'Student discounts'], kind: 'STUDENT_DISCOUNT' },
];
const COUNT: Record<ServiceKey, CountForms> = {
  housing: { ar: { one: 'وحدة منشورة', two: 'وحدتين منشورتين', few: 'وحدات منشورة', many: 'وحدة منشورة' }, en: { one: 'home published', many: 'homes published' } },
  transport: { ar: { one: 'رحلة متاحة', two: 'رحلتين متاحتين', few: 'رحلات متاحة', many: 'رحلة متاحة' }, en: { one: 'ride open', many: 'rides open' } },
  'study-spots': { ar: { one: 'مكان منشور', two: 'مكانين منشورين', few: 'أماكن منشورة', many: 'مكان منشور' }, en: { one: 'place published', many: 'places published' } },
  offers: { ar: { one: 'عرض متاح', two: 'عرضين متاحين', few: 'عروض متاحة', many: 'عرض متاح' }, en: { one: 'offer open', many: 'offers open' } },
};
const UNITS: Record<ServiceKey, Copy>={housing:['في الشهر','per month'],transport:['للمقعد','per seat'],'study-spots':['للدخول','entry'],offers:['للعرض','per offer']};
const scopes: Record<ServiceKey, Copy>={housing:['سكن للإيجار','Rentals only'],transport:['مقاعد في رحلات','Seats on rides'],'study-spots':['دليل أماكن المذاكرة','Study spots directory'],offers:['الأكل والعروض','Food and student deals']};
function kindOptions(service:ServiceKey) { return service==='offers'?Object.entries(KINDS):Object.entries(OPTIONS[service]??{}).map(([k,v])=>[k,[v.ar,v.en] as Copy] as const); }

export function CatalogPage({service}:{service:ServiceKey}) {
  const {id}=useParams();
  const {locale,t,pick}=useLocale();
  const [params,setParams]=useSearchParams();
  const tx=(v:Copy)=>v[locale==='ar'?0:1];
  const [result,setResult]=useState<CatalogResults|CatalogRecord|null>(null);
  const [failure,setFailure]=useState<ApiRequestError|null>(null);
  const [version,retry]=useState(0);
  const [loading,setLoading]=useState(true);
  const [filtersOpen,setFiltersOpen]=useState(false);
  const query=params.toString();
  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true); setResult(null); setFailure(null);
    const search=new URLSearchParams(id?'':query); search.set('locale',locale);
    catalogRequest<CatalogResults|CatalogRecord>(`/public/catalog/${service}${id?`/${encodeURIComponent(id)}`:''}?${search}`,{signal:controller.signal})
      .then(r=>{if(!controller.signal.aborted)setResult(r);})
      .catch((e:ApiRequestError)=>{if(!controller.signal.aborted)setFailure(e);})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[id,service,query,locale,version]);
  const data=result&&'items' in result?result:null;
  const item=result&&'title' in result?result:null;
  const def=SERVICE_BY_KEY[service]; const Icon=SERVICE_ICONS[def.icon];
  const money=(r:CatalogRecord)=>r.price?formatMoney(r.price,locale):null;
  /**
   * The discount a customer reads on a card. An offer carries its own demo
   * discount; a study spot carries the platform's student discount, so the
   * student sees what they pay at the door rather than the shelf price.
   */
  const deal=(r:CatalogRecord):{chip:string;label:string;was:string|null;now:string|null}|null=>{
    const price=r.price===undefined||r.price===null?null:Number(r.price);
    const type=String(r.extras.discountType??'NONE');
    const value=Number(r.extras.discount??0);
    if(type!=='NONE'&&Number.isFinite(value)&&value>0){
      const label=type==='PERCENTAGE'?`${new Intl.NumberFormat(locale==='ar'?'ar-EG':'en-GB',{maximumFractionDigits:2}).format(value)}%`:formatMoney(value.toFixed(2),locale);
      const was=price===null?null:type==='PERCENTAGE'?price/(1-value/100):price+value;
      const rounded=was!==null&&Number.isFinite(was)&&was>price!?Math.round(was*100)/100:null;
      return {chip:tx(['خصم تجريبي','Demo discount']),label,was:rounded===null?null:formatMoney(rounded.toFixed(2),locale),now:null};
    }
    if(service==='study-spots'&&price!==null&&price>0){
      const student=Math.round(price*(1-STUDENT_DISCOUNT_PERCENT/100)*100)/100;
      return {chip:tx(['خصم طلبة','Student discount']),label:`${STUDENT_DISCOUNT_PERCENT}%`,was:formatMoney(price.toFixed(2),locale),now:formatMoney(student.toFixed(2),locale)};
    }
    return null;
  };
  const title=(r:CatalogRecord)=>service==='transport'?`${placeLabel(r.title,locale)} ${locale==='ar'?'إلى':'to'} ${placeLabel(String(r.extras.destination ?? ''),locale)}`:localized(r.title,r.titleEn,locale);
  const itemKind=(r:CatalogRecord)=>kindOptions(service).find(([k])=>k===r.kind)?.[1];
  const dt=new Intl.DateTimeFormat(locale==='ar'?'ar-EG':'en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Cairo'});
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); const next=new URLSearchParams();
    for (const [key,val] of new FormData(event.currentTarget)) if(typeof val==='string'&&val.trim()) next.set(key,val.trim());
    setParams(next);
  }
  function flipPage(page:number) {const next=new URLSearchParams(params);next.set('page',String(page));setParams(next);window.scrollTo({top:0,behavior:'auto'});}
  return <>
    <header className="page-head"><div className="container"><span className="eyebrow">{tx(scopes[service])}</span><h1 className="page-head__title" data-reveal>{item?title(item):pick(def.label)}</h1><p className="page-head__subtitle">{item?(locale==='en'?item.descriptionEn||item.description:item.description)||'':pick(def.description)}</p></div></header>
    <div className="container page-body catalog">
      {!id&&service==='offers'&&<nav aria-label={tx(['أنواع العروض','Offer types'])} className="cluster">
        {OFFER_TABS.map((tab) => {
          const current = (params.get('kind') ?? '') === (tab.kind ?? '') && (params.get('category') ?? '') === (tab.category ?? '');
          return <button className={`sahl-btn ${current?'sahl-btn--primary':'sahl-btn--secondary'}`} key={tab.label[1]} aria-pressed={current} onClick={()=>{const next=new URLSearchParams(params);next.delete('page');next.delete('kind');next.delete('category');if(tab.kind)next.set('kind',tab.kind);if(tab.category)next.set('category',tab.category);setParams(next);}}>{tx(tab.label)}</button>;
        })}
      </nav>}
      {!id&&<>
        <button type="button" className="catalog__filtertoggle" aria-expanded={filtersOpen} aria-controls="catalog-filters" onClick={()=>setFiltersOpen(v=>!v)}>
          {tx(LABELS.filters!)}<span aria-hidden="true">{filtersOpen?'–':'+'}</span>
        </button>
        <form key={`${service}:${query}`} id="catalog-filters" className={`catalog__form sahl-card${filtersOpen?' is-open':''}`} onSubmit={submit} role="search">
        <h2>{tx(LABELS.filters!)}</h2><div className="catalog__fields">
          {SEARCH_KEYS[service].map(k=>k==='kind'||k==='furnishing'?<Select key={k} name={k} label={tx(LABELS[k]!)} defaultValue={params.get(k)||''}><option value="">{tx(LABELS.all!)}</option>{(k==='kind'?kindOptions(service):Object.entries(FURNISHING_LABELS).map(([v,l])=>[v,[l.ar,l.en] as Copy] as const)).map(([v,l])=><option key={v} value={v}>{tx(l)}</option>)}</Select>:<Input key={k} name={k} label={tx(LABELS[k]!)} defaultValue={params.get(k)||''} type={k==='date'?'date':/^(min|max|rooms|seats)$/.test(k)?'number':'search'} min={k==='rooms'||k==='seats'?1:0} max={k==='rooms'||k==='seats'?50:99_999_999} step={k==='min'||k==='max'?'.01':'1'} maxLength={k==='q'?100:80}/>)}
        </div><div className="cluster">{BOOLEAN_KEYS[service]?.map(k=><Checkbox key={k} name={k} label={tx(LABELS[k]!)} value="1" defaultChecked={params.get(k)==='1'}/>)}</div>
        <div className="cluster"><Button type="submit">{tx(LABELS.show!)}</Button><Button variant="ghost" onClick={()=>setParams({})}>{tx(LABELS.clear!)}</Button></div>
      </form>
      </>}
      {id&&<p className="catalog__back"><Link to={def.path}>{locale==='ar'?'→':'←'} {tx(['ارجع للقائمة','Back to results'])}</Link></p>}
      {loading&&<CardSkeletons count={6} label={t('state.loading')}/>}
      {!loading&&failure&&(failure.code==='NOT_FOUND'?<EmptyState title={tx(['النتيجة مش متاحة','This listing is not available'])} body={tx(['ممكن تكون اتشالت أو انتهت.','It may have been removed or expired.'])}/>:<ErrorState title={failure.code==='VALIDATION_ERROR'?tx(['راجع الفلاتر','Check your filters']):t('state.errorTitle')} body={failure.code==='DATABASE_NOT_CONFIGURED'?t('state.notConfiguredBody'):failure.code==='VALIDATION_ERROR'?tx(['راجع النطاق والقيم اللي كتبتها.','Check the range and values you entered.']):t('state.errorBody')} retryLabel={t('state.retry')} onRetry={()=>retry(v=>v+1)}/>)}
      {!loading&&data&&data.items.length>0&&<p className="catalog__count"><b>{formatNumber(data.items.length, locale)}</b> {countLabel(data.items.length, COUNT[service], locale)}{data.hasMore?tx(['+','+']):''}</p>}
      {!loading&&data&&(data.items.length?<div className="catalog__cards">{data.items.map((r,index)=><Link key={r.id} to={`${def.path}/${r.id}`} className={`catalog__tile result-card${r.images[0]?'':' result-card--notext'}`} data-reveal style={{['--d' as string]:`${index*45}ms`}}>{service==='transport'?<span className="result-card__route"><span className="result-card__routefrom">{placeLabel(r.title,locale)}</span><span className="result-card__routearrow" aria-hidden="true">{locale==='ar'?'←':'→'}</span><span className="result-card__routeto">{placeLabel(String(r.extras.destination ?? ''),locale)}</span>{r.extras.departure?<span className="result-card__routetime">{new Intl.DateTimeFormat(locale==='ar'?'ar-EG':'en-GB',{weekday:'short',hour:'2-digit',minute:'2-digit',timeZone:'Africa/Cairo'}).format(new Date(String(r.extras.departure)))}</span>:null}</span>:r.images[0]?<img {...imageProps(r.images[0])} alt="" loading="lazy" decoding="async" className="result-card__media"/>:null}<div className="result-card__body">{itemKind(r)&&<span className="result-card__type">{tx(itemKind(r)!)}</span>}<h2 className="result-card__title">{title(r)}</h2>{r.area&&<p className="result-card__meta"><MapPinIcon size={15}/>{placeLabel(r.area,locale)}</p>}{r.provider&&<p className="result-card__meta">{localized(r.provider,r.providerEn,locale)}</p>}{service==='transport'&&r.extras.available!==undefined&&<p className="result-card__meta">{tx(['مقاعد فاضية','seats left'])}: {formatNumber(Number(r.extras.available), locale)}</p>}{money(r)&&<span className="result-card__pricerow"><span className="result-card__price">{money(r)}</span><span className="result-card__unit">{tx(UNITS[service])}</span></span>}{deal(r)&&<span className="result-card__deal"><span className="result-card__dealchip">{deal(r)!.chip} {deal(r)!.label}</span>{deal(r)!.was!==null&&<s className="result-card__was">{deal(r)!.was}</s>}{deal(r)!.now!==null&&<span className="result-card__studentprice">{deal(r)!.now}</span>}</span>}<span className="service-card__link">{tx(['التفاصيل','Details'])}<ArrowForwardIcon size={15}/></span></div></Link>)}</div>:<EmptyState icon={<Icon size={27}/>} title={tx(EMPTY[service][0])} body={tx(EMPTY[service][1])}/>)}
      {data&&(data.page>1||data.hasMore)&&<nav className="cluster" aria-label={tx(['صفحات النتائج','Result pages'])}>{data.page>1&&<Button variant="secondary" onClick={()=>flipPage(data.page-1)}>{tx(['السابق','Previous'])}</Button>}{data.hasMore&&<Button onClick={()=>flipPage(data.page+1)}>{tx(['التالي','Next'])}</Button>}</nav>}
      {item&&<article className="catalog__detail sahl-card">
        <Gallery images={item.images} title={title(item)} label={tx(['صور المكان','Photos'])} />
        <div className="detail-head">
          <h2 className="detail-head__title">{title(item)}</h2>
          <div className="detail-head__meta">{item.area&&<span><MapPinIcon size={15}/>{placeLabel(item.area,locale)}</span>}{itemKind(item)&&<Badge>{tx(itemKind(item)!)}</Badge>}{item.extras.verified===true&&<Badge tone="success">{tx(['موثّق','Verified'])}</Badge>}{item.provider&&<span className="detail-head__driver">{typeof item.extras.driverPhoto==='string'&&item.extras.driverPhoto?<img src={item.extras.driverPhoto} alt="" loading="lazy" decoding="async"/>:null}<Badge>{localized(item.provider,item.providerEn,locale)}</Badge>{typeof item.extras.driverId==='string'&&item.extras.driverId?<DriverRating driverId={item.extras.driverId}/>:null}</span>}</div>
          {money(item)&&<p className="detail-head__price">{money(item)}<span className="detail-head__unit">{service==='housing'?t('units.perMonth'):service==='transport'?t('units.perSeat'):''}</span></p>}
          {deal(item)&&<p className="result-card__deal">{deal(item)!.chip} {deal(item)!.label}{deal(item)!.was!==null&&<s className="result-card__was">{deal(item)!.was}</s>}{deal(item)!.now!==null&&<span className="result-card__studentprice">{deal(item)!.now}</span>}</p>}
        </div>
        <dl className="catalog__facts">{Object.entries(item.extras).filter(([k,v])=>v!==null&&!!LABELS[k]&&k!=='discount'&&k!=='verified'&&(item.kind==='FOOD'||!['pickup','delivery','deliveryFee','minutes','quantity'].includes(k))).map(([k,v])=><div key={k}><dt>{tx(LABELS[k]!)}</dt><dd>{typeof v==='boolean'?tx(LABELS[v?'yes':'no']!):/^(departure|endsAt)$/.test(k)&&typeof v==='string'?dt.format(new Date(v)):k==='furnishing'&&typeof v==='string'?pick(FURNISHING_LABELS[v]??{ar:v,en:v}):k==='color'&&typeof v==='string'?(VEHICLE_COLOR[v]?.[locale==='ar'?0:1]??v):(k==='city'||k==='area')&&typeof v==='string'?placeLabel(v,locale):k==='deliveryFee'&&typeof v==='string'?formatMoney(v,locale):v}</dd></div>)}
        {item.extras.discount&&<div><dt>{tx(LABELS.discount!)}</dt><dd>{item.extras.discountType==='PERCENTAGE'?`${item.extras.discount}%`:formatMoney(String(item.extras.discount),locale)}</dd></div>}</dl>
        {item.features?.length?<ul className="cluster">{item.features.map(x=><li key={x}><Badge tone="success">{x}</Badge></li>)}</ul>:null}
        {item.hours?.length?<div><h2>{tx(['مواعيد العمل','Opening hours'])}</h2><dl className="catalog__facts">{item.hours.map(x=><div key={x.day}><dt>{pick(DAY_LABELS[x.day]??{ar:x.day,en:x.day})}</dt><dd dir="auto">{x.isClosed?tx(['مغلق','Closed']):`${minute(x.opensMinute)} – ${minute(x.closesMinute)}`}</dd></div>)}</dl></div>:null}
        {item.coordinates&&<a className="service-card__link" href={`https://www.openstreetmap.org/?mlat=${encodeURIComponent(item.coordinates[0])}&mlon=${encodeURIComponent(item.coordinates[1])}`} target="_blank" rel="noreferrer">{tx(['اعرض موقع المكان على الخريطة','Open location on the map'])}</a>}
        {id&&<ReviewsBlock service={service} targetId={id}/>}
        {service==='housing'&&id&&<HousingPanel propertyId={id} whatsapp={(item.extras.whatsapp as string|null) ?? null} ownerName={item.provider?localized(item.provider,item.providerEn,locale):null}/>}
        {service==='offers'&&item.kind==='FOOD'&&item.extras.bookable===true&&item.extras.restaurantId&&<BookingPanel
          mode="reserve"
          targetId={item.id}
          restaurantId={String(item.extras.restaurantId)}
          price={null}
          unit={''}
        />}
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
      </article>}
    </div>
  </>;
}
/** The photos, one big and the rest as thumbnails under it. A listing with a
 *  single photo shows just the photo, with no empty frame beside it. */
function Gallery({images,title,label}:{images:string[];title:string;label:string}) {
  const [active,setActive]=useState(0);
  if(!images.length) return null;
  const current=images[Math.min(active,images.length-1)] ?? images[0]!;
  return <div className="detail-gallery">
    <div className="detail-gallery__main"><img {...imageProps(current,[640,960],'(min-width: 900px) 62vw, 100vw')} alt={title} loading="eager" decoding="async"/></div>
    {images.length>1&&<ul className="detail-gallery__thumbs" aria-label={label}>{images.map((u,i)=><li key={`${u}-${i}`}><button type="button" className={i===active?'is-active':''} aria-pressed={i===active} onClick={()=>setActive(i)}><img {...imageProps(u,[320],'120px')} alt="" loading="lazy" decoding="async"/></button></li>)}</ul>}
  </div>;
}

function minute(n:number) {return `${Math.floor(n/60).toString().padStart(2,'0')}:${(n%60).toString().padStart(2,'0')}`;}
