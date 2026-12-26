import { Link } from 'react-router-dom';
import { SafeImage } from '../../components/ui/SafeImage';
import { placeLabel } from '../../lib/places';
import type { OfferCard, PropertyCard, StudySpotCard, TripCard } from '@sahl/shared';
import {
  BUSINESS_TYPE_LABELS,
  FURNISHING_LABELS,
  PROPERTY_TYPE_LABELS,
  STUDY_SPOT_CATEGORY_LABELS,
  formatMoney,
} from '@sahl/shared';
import { useLocale } from '../../i18n/LocaleContext';
import { ClockIcon, MapPinIcon, SeatIcon } from '../../components/icons';
import { Badge } from '../../components/ui/primitives';

/** Result cards. Every field is a real database value; nothing is filled in. */

/* A listing with no title of its own used to print a dash where the name goes.
   A dash is not a name: the card says what the thing is instead
   (review, 22 Dec 2026). */
const blank = (value: string | null | undefined) => !value || value.trim() === '' || value.trim() === '—';

export function PropertyResultCard({ item }: { item: PropertyCard }) {
  const { t, pick, locale } = useLocale();
  return (
    <Link to={`/housing/${item.id}`} className="result-card">
      {item.imageUrl ? (
        <SafeImage src={item.imageUrl} alt={item.title} className="result-card__media" />
      ) : (
        <div className="result-card__media" aria-hidden="true" />
      )}
      <div className="result-card__body">
                <h3 className="result-card__title">
          {String(item.id).startsWith('demo-') && (
            <>
              <span className="result-card__demo">{locale === 'ar' ? 'تجريبي' : 'Sample'}</span>{' '}
            </>
          )}
          {blank(item.title)
            ? item.area
              ? locale === 'ar' ? `وحدة في ${placeLabel(item.area, locale)}` : `A home in ${placeLabel(item.area, locale)}`
              : locale === 'ar' ? 'وحدة للسكن' : 'A home'
            : item.title}
        </h3>
        <div className="result-card__meta">
          <MapPinIcon size={14} />
          {item.area && (
            <>
              <span>{placeLabel(item.area, locale)}</span>
              <span>·</span>
            </>
          )}
          <span>{pick(PROPERTY_TYPE_LABELS[item.propertyType] ?? { ar: '', en: '' })}</span>
          <span>·</span>
          <span>{pick(FURNISHING_LABELS[item.furnishing] ?? { ar: '', en: '' })}</span>
        </div>
        <p className="result-card__price">
          {formatMoney(item.monthlyRent, locale)} <span className="result-card__meta">{t('units.perMonth')}</span>
        </p>
      </div>
    </Link>
  );
}

export function TripResultCard({ item }: { item: TripCard }) {
  const { t, locale } = useLocale();
  const depart = new Date(item.departAt);
  const dateLabel = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    timeZone: 'Africa/Cairo',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(depart);

  return (
    <Link to={`/transport/${item.id}`} className="result-card">
      <div className="result-card__body">
        <Badge tone="info" dot>
          {dateLabel}
        </Badge>
                <h3 className="result-card__title">
          {String(item.id).startsWith('demo-') && (
            <>
              <span className="result-card__demo">{locale === 'ar' ? 'تجريبي' : 'Sample'}</span>{' '}
            </>
          )}
          {placeLabel(item.originLabel, locale)} {locale === 'ar' ? 'إلى' : 'to'} {placeLabel(item.destinationLabel, locale)}
        </h3>
        <div className="result-card__meta">
          <SeatIcon size={14} />
          <span>
            {item.seatsAvailable} {t('units.seats')}
          </span>
          <span>·</span>
          <span>{item.driverName}</span>
          {item.vehicleLabel && (
            <>
              <span>·</span>
              <span>{item.vehicleLabel}</span>
            </>
          )}
        </div>
        <p className="result-card__price">
          {formatMoney(item.seatPrice, locale)} <span className="result-card__meta">{t('units.perSeat')}</span>
        </p>
      </div>
    </Link>
  );
}

export function StudySpotResultCard({ item }: { item: StudySpotCard }) {
  const { t, pick, locale } = useLocale();
  return (
    <Link to={`/study-spots/${item.id}`} className="result-card">
      {item.imageUrl ? (
        <SafeImage src={item.imageUrl} alt={item.name} className="result-card__media" />
      ) : (
        <div className="result-card__media" aria-hidden="true" />
      )}
      <div className="result-card__body">
                <h3 className="result-card__title">
          {String(item.id).startsWith('demo-') && (
            <>
              <span className="result-card__demo">{locale === 'ar' ? 'تجريبي' : 'Sample'}</span>{' '}
            </>
          )}
          {blank(item.name) ? (locale === 'ar' ? 'مكان مذاكرة' : 'A study spot') : item.name}
        </h3>
        <div className="result-card__meta">
          <MapPinIcon size={14} />
          {item.area && (
            <>
              <span>{placeLabel(item.area, locale)}</span>
              <span>·</span>
            </>
          )}
          <span>{pick(STUDY_SPOT_CATEGORY_LABELS[item.category] ?? { ar: '', en: '' })}</span>
        </div>
        {item.priceFrom && (
          <p className="result-card__price">
            {t('units.from')} {formatMoney(item.priceFrom, locale)}
          </p>
        )}
      </div>
    </Link>
  );
}

export function OfferResultCard({ item }: { item: OfferCard }) {
  const { pick, locale, t } = useLocale();
  return (
    <Link to={`/offers/${item.id}`} className="offer-card">
      {item.imageUrl ? (
        <SafeImage src={item.imageUrl} alt={item.title} className="offer-card__thumb" />
      ) : (
        <div className="offer-card__thumb" aria-hidden="true" />
      )}
      <div className="offer-card__body">
        <p className="offer-card__title">
          {blank(item.title)
            ? item.providerName
              ? locale === 'ar' ? `عرض من ${item.providerName}` : `An offer from ${item.providerName}`
              : locale === 'ar' ? 'عرض طلابي' : 'A student offer'
            : item.title}
        </p>
        <p className="offer-card__meta">
          {item.providerName} ·{' '}
          {pick(BUSINESS_TYPE_LABELS[item.businessType as keyof typeof BUSINESS_TYPE_LABELS] ?? { ar: '', en: '' })}
        </p>
        {item.price && (
          <p className="offer-card__price">
            {/* A "was" price that equals the price is not a saving: it is the same
                number twice (review, 22 Dec 2026). */}
            {item.originalPrice && Number(item.originalPrice) > Number(item.price) && (
              <s className="offer-card__was">
                {locale === 'ar' ? 'كان' : 'was'} {formatMoney(item.originalPrice, locale)}
              </s>
            )}
            <span className="offer-card__now">
              {item.originalPrice && Number(item.originalPrice) > Number(item.price) ? (locale === 'ar' ? 'دلوقتي ' : 'now ') : ''}
              {formatMoney(item.price, locale)}
            </span>
          </p>
        )}
        {item.discountLabel && (
          <span>
            <Badge tone="accent">{locale === 'ar' ? `خصم تجريبي ${item.discountLabel}` : `Demo discount ${item.discountLabel}`}</Badge>
          </span>
        )}
        {item.endsAt && (
          <p className="offer-card__meta">
            <ClockIcon size={12} /> {new Date(item.endsAt).toLocaleDateString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB')}
          </p>
        )}
        <span className="sr-only">{t('offers.viewAll')}</span>
      </div>
    </Link>
  );
}
