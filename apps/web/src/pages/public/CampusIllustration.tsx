import { SERVICE_CATALOGUE } from '@sahl/shared';
import { SERVICE_ICONS, MapPinIcon } from '../../components/icons';
import { useLocale } from '../../i18n/LocaleContext';

export function CampusIllustration() {
  const { locale, pick } = useLocale();
  return <div className="campus" aria-hidden="true">
    <div className="campus__top"><span className="campus__dot"/>{locale === 'ar' ? 'دليل الطالب · طنطا' : 'THE CAMPUS GUIDE · TANTA'}</div>
    <svg className="campus__map" viewBox="0 0 540 420" preserveAspectRatio="xMidYMid slice" fill="none">
      <defs>
        <pattern id="campus-dots" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#C3CDC8" opacity=".8"/></pattern>
        <linearGradient id="campus-fade" x2="0" y2="1" gradientUnits="objectBoundingBox"><stop stopColor="#FAFCF8"/><stop offset="1" stopColor="#DBEEE2"/></linearGradient>
      </defs>
      <rect width="540" height="420" fill="url(#campus-fade)"/><rect width="540" height="420" fill="url(#campus-dots)"/>
      <path d="M-8 110 150 20 230 48 258 0M-18 269l196-81 140-71L530 105M57 423l101-72 102-23 164-112 133-49M-12 327l146-52 86-18L415 90l116-51M66-6l70 118 32 50-6 23-32 88 57 156M197-24l49 150 22 60 52 68 36 107-8 63M334-12l33 128 108 174 81 54M479-15l-21 80-17 80 6 83 36 178" stroke="#C3DCD0" strokeWidth="7" strokeLinejoin="round"/>
      <path d="M-8 110 150 20 230 48 258 0M-18 269l196-81 140-71L530 105M57 423l101-72 102-23 164-112 133-49M-12 327l146-52 86-18L415 90l116-51M66-6l70 118 32 50-6 23-32 88 57 156M197-24l49 150 22 60 52 68 36 107-8 63M334-12l33 128 108 174 81 54M479-15l-21 80-17 80 6 83 36 178" stroke="#fff" strokeWidth="3" strokeLinejoin="round"/>
      <path d="M48 177c66-28 103-24 142-10 49 19 87 15 117-17 37-39 78-54 171-37" stroke="#0E7357" strokeOpacity=".58" strokeWidth="2" strokeDasharray="4 6"/>
      <path d="M93 277c21 52 79 69 150 45 85-29 167-84 217-49" stroke="#E37824" strokeOpacity=".8" strokeWidth="2" strokeDasharray="3 6"/>
      <circle cx="269" cy="192" r="68" fill="#0E7357" opacity=".075"/><circle cx="269" cy="192" r="56" stroke="#0E7357" opacity=".18"/>
      <path d="M363 280c18-17 40-32 54-35l27 35-56 36zM50 64l52-30 28 56-51 30z" fill="#A4D6B9" opacity=".65"/>
    </svg>
    <div className="campus__pin"><MapPinIcon size={26}/><b>{locale === 'ar' ? 'جامعة طنطا' : 'Tanta University'}</b></div>
    {SERVICE_CATALOGUE.map((item, i) => { const Icon = SERVICE_ICONS[item.icon]; return <div className={`campus__service campus__service--${i}`} key={item.key}><span><Icon size={19}/></span><b>{pick(item.label)}</b></div>; })}
    <div className="campus__foot"><span>⌖</span>{locale === 'ar' ? 'رسم توضيحي، مش خريطة فعلية' : 'An illustration, not a street map'}</div>
  </div>;
}
