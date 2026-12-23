import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { catalogRequest } from '../../lib/api';
import { OpsSection } from '../../components/layout/OpsShell';
import { BarList, ColumnChart, TimeSeriesChart } from '../../components/charts/Charts';
import { formatMoney } from '../../lib/format';
import { statusText } from '../../lib/statusText';

type Payload = {
  days: number;
  series: Array<{ day: string; orders: number; revenue: string }>;
  statuses: Array<{ status: string; count: number }>;
  topBusinesses: Array<{ id: string; name: string; nameEn: string | null; area: string | null; orders: number; revenue: string }>;
};

const STATUS_AR: Record<string, string> = {
  NEW: 'جديد',
  ACCEPTED: 'متقبل',
  PREPARING: 'بيتجهز',
  READY: 'جاهز',
  OUT_FOR_DELIVERY: 'في الطريق',
  COMPLETED: 'مكتمل',
  CANCELLED: 'ملغي',
};
const STATUS_EN: Record<string, string> = {
  NEW: 'New',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  READY: 'Ready',
  OUT_FOR_DELIVERY: 'On the way',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};
/* One colour per state, the same on every screen. */
/* One palette, the site's own: orange for what is new, three greens for the
   work in progress, grey for what stopped. No brown, no extra hues (review,
   23 Dec 2026). */
const STATUS_COLOR: Record<string, string> = {
  NEW: '#c2571a',
  ACCEPTED: '#6a9c86',
  PREPARING: '#6a9c86',
  READY: '#3f7f6b',
  OUT_FOR_DELIVERY: '#3f7f6b',
  COMPLETED: '#0b5a44',
  CANCELLED: '#9a938a',
};

export function AdminCharts() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    catalogRequest<Payload>('/admin/charts')
      .then((next) => !cancelled && setData(next))
      .catch(() => !cancelled && setError(L('مش قادرين نقرا الأرقام دلوقتي.', 'Could not read the figures just now.')));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) return <p className="ops__error">{error}</p>;
  if (!data) return <p className="ops__state-line">{L('بنقرا الأرقام…', 'Reading the figures…')}</p>;

  return (
    <>
      <OpsSection title={L('الطلبات والمبيعات آخر ١٤ يوم', 'Orders and sales, last 14 days')}>
        <TimeSeriesChart points={data.series} />
      </OpsSection>
      <OpsSection title={L('الطلبات على الحالات', 'Orders by status')}>
        <ColumnChart
          rows={data.statuses.map((row) => ({
            key: row.status,
            label: statusText(locale === 'ar' ? STATUS_AR : STATUS_EN, row.status, locale),
            value: row.count,
          }))}
          colors={STATUS_COLOR}
          ariaLabel={L('توزيع الطلبات على الحالات', 'Orders by status')}
        />
      </OpsSection>
      <OpsSection title={L('أفضل ٥ أنشطة بالمبيعات', 'Top five businesses by sales')}>
        <BarList
          rows={data.topBusinesses.map((row) => ({
            key: row.id,
            label: `${locale === 'ar' ? row.name : row.nameEn ?? row.name}${row.area ? ` · ${row.area}` : ''}`,
            value: Number(row.revenue) || 0,
            hint: formatMoney(row.revenue, locale),
          }))}
          ariaLabel={L('أفضل ٥ أنشطة بالمبيعات', 'Top five businesses by sales')}
        />
      </OpsSection>
    </>
  );
}
