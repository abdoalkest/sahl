import { Link } from 'react-router-dom';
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

export function PropertyResultCard({ item }: { item: PropertyCard }) {
  const { t, pick, locale } = useLocale();
  return (
    <Link to={`/housing/${item.id}`} className="result-card">
      {item.imageUrl ? (
        <img className="result-card__media" src={item.imageUrl} alt={item.title} loading="lazy" />
      ) : (
        <div className="result-card__media" aria-hidden="true" />
      )}
      <div className="result-card__body">
        <h3 className="result-card__title">{item.title}</h3>
        <div className="result-card__meta">
          <MapPinIcon size={14} />
          <span>{item.area ?? '—'}</span>
          <span>·</span>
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
  const dateLabel = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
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
        <img className="result-card__media" src={item.imageUrl} alt={item.name} loading="lazy" />
      ) : (
        <div className="result-card__media" aria-hidden="true" />
      )}
      <div className="result-card__body">
        <h3 className="result-card__title">{item.name}</h3>
        <div className="result-card__meta">
          <MapPinIcon size={14} />
          <span>{item.area ?? '—'}</span>
          <span>·</span>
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
        <img className="offer-card__thumb" src={item.imageUrl} alt={item.title} loading="lazy" />
      ) : (
        <div className="offer-card__thumb" aria-hidden="true" />
      )}
      <div className="offer-card__body">
        <p className="offer-card__title">{item.title}</p>
        <p className="offer-card__meta">
          {item.providerName} ·{' '}
          {pick(BUSINESS_TYPE_LABELS[item.businessType as keyof typeof BUSINESS_TYPE_LABELS] ?? { ar: '', en: '' })}
        </p>
        {item.price && (
          <p className="offer-card__price">
            {item.priceBefore && (
              <s className="offer-card__was">
                {locale === 'ar' ? 'كان' : 'was'} {formatMoney(item.priceBefore, locale)}
              </s>
            )}
            <span className="offer-card__now">
              {item.priceBefore ? (locale === 'ar' ? 'دلوقتي ' : 'now ') : ''}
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
            <ClockIcon size={12} /> {new Date(item.endsAt).toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-GB')}
          </p>
        )}
        <span className="sr-only">{t('offers.viewAll')}</span>
      </div>
    </Link>
  );
}
