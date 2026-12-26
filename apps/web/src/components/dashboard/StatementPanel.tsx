import { useEffect, useState } from 'react';
import { catalogRequest } from '../../lib/api';
import { MonthField } from '../ui/primitives';
import { useLocale } from '../../i18n/LocaleContext';
import { formatDay, formatMoney } from '../../lib/format';

/**
 * What the provider earned in a month, and what the platform kept.
 *
 * One line per finished order or ride, written once: reading the page twice
 * never doubles a line, and the same rows go out as a CSV so a provider can
 * check them against their own books (owner, 23 Dec 2026).
 */

type Statement = {
  period: string;
  totals: { gross: string; commission: string; net: string; count: number; couponDiscount?: string; couponOrders?: number };
  lines: Array<{ id: string; kind: string; reference: string; occurredAt: string; gross: string; commission: string; net: string }>;
  payouts: Array<{ id: string; amount: string; status: string; paidAt: string | null }>;
};

export function StatementPanel({ restaurantId }: { restaurantId?: string | null } = {}) {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [period, setPeriod] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [data, setData] = useState<Statement | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setFailed(false);
    catalogRequest<Statement>(`/provider/statements?period=${period}${restaurantId ? `&restaurantId=${encodeURIComponent(restaurantId)}` : ''}`)
      .then((answer) => live && setData(answer))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [period, restaurantId]);

  return (
    <section className="statement" aria-label={L('كشف الحساب', 'Statement')}>
      <header className="statement__head">
        <h2>{L('كشف الحساب', 'Statement')}</h2>
        <MonthField label={L('الشهر', 'Month')} value={period} onChange={setPeriod} locale={locale === 'ar' ? 'ar' : 'en'} />
        <a
          className="statement__csv"
          href={`/api/v1/provider/statements.csv?period=${period}${restaurantId ? `&restaurantId=${encodeURIComponent(restaurantId)}` : ''}`}
        >
          {L('تصدير CSV', 'Export CSV')}
        </a>
      </header>

      {failed && <p className="statement__note">{L('مش قادرين نقرا الكشف دلوقتي.', 'Could not read the statement just now.')}</p>}
      {!data && !failed && <p className="statement__note">{L('بنجمع أرقام الشهر ده', 'Adding up this month')}</p>}

      {data && (
        <>
          <dl className="statement__totals">
            <div><dt>{L('إجمالي', 'Gross')}</dt><dd>{formatMoney(data.totals.gross, locale)}</dd></div>
            <div><dt>{L('عمولة المنصة', 'Commission')}</dt><dd>{formatMoney(data.totals.commission, locale)}</dd></div>
            <div><dt>{L('الصافي', 'Net')}</dt><dd>{formatMoney(data.totals.net, locale)}</dd></div>
            <div><dt>{L('عدد العمليات', 'Lines')}</dt><dd>{data.totals.count}</dd></div>
            {/* The coupons the shop honoured: taken from its own money, so it
                has to read them here rather than guess why the total is lower. */}
            {data.totals.couponDiscount && Number(data.totals.couponDiscount) > 0 && (
              <div>
                <dt>{L('خصم كوبونات (على المحل)', 'Coupon discounts (paid by the shop)')}</dt>
                <dd>
                  {formatMoney(data.totals.couponDiscount, locale)}
                  {data.totals.couponOrders ? ` · ${data.totals.couponOrders}` : ''}
                </dd>
              </div>
            )}
          </dl>
          {data.lines.length === 0 ? (
            <p className="statement__note">{L('مفيش عمليات مكتملة في الشهر ده.', 'No completed work in this month.')}</p>
          ) : (
            <ul className="statement__lines">
              {data.lines.map((line) => (
                <li key={line.id}>
                  <span>{line.reference}</span>
                  <span>{formatDay(line.occurredAt, locale)}</span>
                  <b>{formatMoney(line.net, locale)}</b>
                </li>
              ))}
            </ul>
          )}
          {data.payouts.length > 0 && (
            <ul className="statement__payouts">
              {data.payouts.map((payout) => (
                <li key={payout.id}>
                  {L('تحويل', 'Payout')} {formatMoney(payout.amount, locale)} · {payout.status}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
