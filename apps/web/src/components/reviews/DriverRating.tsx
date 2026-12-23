import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { catalogRequest } from '../../lib/api';
import { formatNumber } from '../../lib/format';

/**
 * The driver's rating, read from the reviews of every trip he drove.
 *
 * A student picks a driver, not a departure, so the number beside his name is
 * his whole record. Nothing is shown until someone who finished a ride with him
 * has written one, and the count says how many people that was.
 */
export function DriverRating({ driverId }: { driverId: string }) {
  const { locale } = useLocale();
  const [answer, setAnswer] = useState<{ average: number | null; count: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    catalogRequest<{ average: number | null; count: number }>(
      `/public/reviews?targetType=DRIVER&targetId=${encodeURIComponent(driverId)}`,
    )
      .then((result) => {
        if (!cancelled) setAnswer({ average: result.average, count: result.count });
      })
      .catch(() => {
        if (!cancelled) setAnswer({ average: null, count: 0 });
      });
    return () => {
      cancelled = true;
    };
  }, [driverId]);

  if (!answer || answer.count === 0 || answer.average === null) return null;

  return (
    <span
      className="driver-rate"
      title={
        locale === 'ar'
          ? `متوسط تقييم ${formatNumber(answer.count, locale)} رحلة خلصت`
          : `Average of ${formatNumber(answer.count, locale)} finished rides`
      }
    >
      <span className="driver-rate__star" aria-hidden="true">
        ★
      </span>
      <span className="driver-rate__value">{answer.average.toFixed(1)}</span>
      <span className="driver-rate__count">({formatNumber(answer.count, locale)})</span>
    </span>
  );
}
