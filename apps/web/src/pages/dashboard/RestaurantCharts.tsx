import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { catalogRequest } from '../../lib/api';
import { OpsSection } from '../../components/layout/OpsShell';
import { BarList, TimeSeriesChart } from '../../components/charts/Charts';

type Payload = {
  days: number;
  series: Array<{ day: string; orders: number; revenue: string }>;
  topItems: Array<{ id: string; title: string; titleEn: string | null; quantity: number }>;
};

/** The owner's own numbers, from the same endpoint family as the desk tables. */
export function RestaurantCharts() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    catalogRequest<Payload>('/provider/restaurant/charts')
      .then((next) => !cancelled && setData(next))
      .catch(() => !cancelled && setError(L('مش قادرين نقرا أرقامك دلوقتي.', 'Could not read your figures just now.')));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) return <p className="ops__error">{error}</p>;
  if (!data) return <p className="ops__state-line">{L('بنقرا الأرقام…', 'Reading the figures…')}</p>;

  return (
    <>
      <OpsSection title={L('مبيعاتك آخر ١٤ يوم', 'Your sales, last 14 days')}>
        <TimeSeriesChart points={data.series} />
      </OpsSection>
      <OpsSection title={L('أكثر ٥ أصناف مبيعًا', 'Five best-selling items')}>
        <BarList
          rows={data.topItems.map((row) => ({
            key: row.id,
            label: locale === 'ar' ? row.title : row.titleEn ?? row.title,
            value: row.quantity,
            hint: `${row.quantity}`,
          }))}
          ariaLabel={L('أكثر ٥ أصناف مبيعًا', 'Five best-selling items')}
        />
      </OpsSection>
    </>
  );
}
