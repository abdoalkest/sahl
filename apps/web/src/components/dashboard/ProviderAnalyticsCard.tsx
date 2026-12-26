import { useEffect, useState } from 'react';
import { catalogRequest } from '../../lib/api';
import { useLocale } from '../../i18n/LocaleContext';
import { formatMoney, formatNumber } from '../../lib/format';
import { OpsEmpty, OpsSection } from '../layout/OpsShell';

/**
 * Thirty days of the shop, in numbers an owner can act on: what came in, what
 * sold most, when people order, and how many came back. The figures are read
 * from the same completed orders the orders screen shows (owner, 23 Dec 2026).
 */
type Analytics = {
  window: string;
  orders: number;
  revenue: string;
  averageOrder: string | null;
  customers: number;
  returning: number;
  topItems: Array<{ label: string; count: number }>;
  busiestHours: Array<{ hour: number; count: number }>;
};

export function ProviderAnalyticsCard({ restaurantId }: { restaurantId?: string | null }) {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [data, setData] = useState<Analytics | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setFailed(false);
    catalogRequest<Analytics>(`/provider/analytics${restaurantId ? `?restaurantId=${encodeURIComponent(restaurantId)}` : ''}`)
      .then((answer) => live && setData(answer))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [restaurantId]);

  const clock = (hour: number) => {
    const h = hour % 12 === 0 ? 12 : hour % 12;
    const suffix = hour < 12 ? L('ص', 'am') : L('م', 'pm');
    return `${formatNumber(h, locale)} ${suffix}`;
  };

  return (
    <OpsSection title={L('تحليلات آخر ٣٠ يوم', 'The last 30 days')} note={L('من الأوردرات المكتملة بس، من غير طلبات التجربة.', 'Completed orders only, preview orders left out.')}>
      {failed && <p className="ops__state-line">{L('مش قادرين نقرا الأرقام دلوقتي.', 'Could not read the numbers just now.')}</p>}
      {!data && !failed && <p className="ops__state-line">{L('بنجمع الأرقام…', 'Adding up the numbers…')}</p>}
      {data && data.orders === 0 && (
        <OpsEmpty title={L('مفيش أوردرات مكتملة في الفترة دي', 'No completed orders in this window')} note={L('أول أوردر يكتمل هيظهر هنا بأرقامه.', 'The first completed order shows up here with its numbers.')} />
      )}
      {data && data.orders > 0 && (
        <>
          <div className="ops__figures">
            <div className="ops__fig">
              <p className="ops__figvalue">{formatMoney(data.revenue, locale)}</p>
              <p className="ops__figlabel">{L('مبيعات مكتملة', 'completed sales')}</p>
            </div>
            <div className="ops__fig">
              <p className="ops__figvalue">{formatNumber(data.orders, locale)}<small>{L('أوردر', 'orders')}</small></p>
              <p className="ops__figlabel">{L('عدد الأوردرات', 'orders placed')}</p>
            </div>
            <div className="ops__fig">
              <p className="ops__figvalue">{data.averageOrder ? formatMoney(data.averageOrder, locale) : '—'}</p>
              <p className="ops__figlabel">{L('متوسط الأوردر', 'average order')}</p>
            </div>
            <div className="ops__fig">
              <p className="ops__figvalue">{formatNumber(data.returning, locale)}<small>{L('من', 'of')} {formatNumber(data.customers, locale)}</small></p>
              <p className="ops__figlabel">{L('طلبة رجعوا تاني', 'customers who came back')}</p>
            </div>
          </div>
          <div className="ops__grid2">
            <div>
              <h3 className="ops__subtitle">{L('الأكتر طلبًا', 'Ordered most')}</h3>
              <ul className="rrep__list">
                {data.topItems.map((row) => (
                  <li key={row.label}><span>{row.label}</span><b>{formatNumber(row.count, locale)}</b></li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="ops__subtitle">{L('أوقات الزحمة', 'Busiest hours')}</h3>
              <ul className="rrep__list">
                {data.busiestHours.map((row) => (
                  <li key={row.hour}><span>{clock(row.hour)}</span><b>{formatNumber(row.count, locale)}</b></li>
                ))}
              </ul>
            </div>
          </div>
        </>
      )}
    </OpsSection>
  );
}
