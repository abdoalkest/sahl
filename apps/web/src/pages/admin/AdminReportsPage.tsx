import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { catalogRequest } from '../../lib/api';
import { formatMoney, formatNumber } from '../../lib/format';

/**
 * The desk's reports: every number is a query, and every chart is drawn from
 * what the query returned. A section with no rows says «مفيش بيانات» instead of
 * drawing a line along zero, because a chart of nothing reads as a platform of
 * nothing (owner, 22 Dec 2026).
 */

type Bucket = { status?: string; role?: string; count: number };
type Day = { day: string; signups: number };
type Reports = {
  window: number;
  oldestRow: string | null;
  accounts: { byRole: Bucket[]; byStatus: Bucket[]; students: { total: number; verified: number }; signupsPerDay: Day[] };
  providers: Array<{ role: string; status: string; count: number }>;
  offers: { byStatus: Bucket[]; averagePrice: string | null; topShops: Array<{ name: string; orders: number; value: string | null }> };
  rides: { bookingsByStatus: Bucket[]; occupancy: Array<{ route: string; booked: number; total: number; departAt: string }> };
  housing: { unitsByStatus: Bucket[]; requestsByStatus: Bucket[] };
  orders: { byStatus: Bucket[]; averageValue: string | null; completedValue: string | null };
  money: { sales: string | null; codes: { issued: number; redeemed: number; feeOwed: string } };
  complaints: Bucket[];
  reviews: Array<{ targetType: string; average: number | null; count: number }>;
};

const ROLE_WORDS: Record<string, [string, string]> = {
  STUDENT: ['طلبة', 'Students'],
  PROPERTY_OWNER: ['أصحاب سكن', 'Landlords'],
  DRIVER: ['سواقين', 'Drivers'],
  RESTAURANT_OWNER: ['مطاعم وكافيهات', 'Shops'],
  ADMIN: ['إدارة', 'Desk'],
};

const STATUS_WORDS: Record<string, [string, string]> = {
  APPROVED: ['منشور', 'Live'],
  PENDING_APPROVAL: ['مستني موافقة', 'Waiting'],
  REJECTED: ['مرفوض', 'Rejected'],
  PAUSED: ['متوقف', 'Paused'],
  COMPLETED: ['مكتمل', 'Done'],
  ACCEPTED: ['مقبول', 'Accepted'],
  REQUESTED: ['طلب', 'Asked'],
  CANCELLED_BY_STUDENT: ['ملغي (طالب)', 'Cancelled'],
  CANCELLED_BY_DRIVER: ['ملغي (سواق)', 'Cancelled'],
  PREPARING: ['بيتجهز', 'Preparing'],
  OUT_FOR_DELIVERY: ['في الطريق', 'On the way'],
  NEW: ['جديد', 'New'],
  AVAILABLE: ['متاح', 'Available'],
  SUSPENDED: ['موقوف', 'Suspended'],
  SUBMITTED: ['مستني', 'Waiting'],
  OPEN: ['مفتوحة', 'Open'],
};

function Bars({ rows, locale }: { rows: Array<{ label: string; value: number }>; locale: 'ar' | 'en' }) {
  const max = Math.max(...rows.map((row) => row.value), 1);
  return (
    <ul className="rep__bars">
      {rows.map((row) => (
        <li key={row.label}>
          <span className="rep__barlabel">{row.label}</span>
          <span className="rep__bartrack">
            <span className="rep__barfill" style={{ inlineSize: `${(row.value / max) * 100}%` }} />
          </span>
          <span className="rep__barvalue">{formatNumber(row.value, locale)}</span>
        </li>
      ))}
    </ul>
  );
}

function Line({ days, locale }: { days: Day[]; locale: 'ar' | 'en' }) {
  if (days.length === 0) return null;
  const width = 320;
  const height = 90;
  const max = Math.max(...days.map((day) => day.signups), 1);
  const step = days.length > 1 ? width / (days.length - 1) : width;
  const points = days.map((day, index) => `${index * step},${height - (day.signups / max) * (height - 12) - 6}`).join(' ');
  return (
    <div className="rep__line">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={locale === 'ar' ? 'التسجيلات يوم بيوم' : 'Signups per day'}>
        <polyline points={points} fill="none" stroke="var(--color-accent, #1d5c3a)" strokeWidth="2" strokeLinejoin="round" />
      </svg>
      <div className="rep__linefoot">
        <span>{days[0]?.day}</span>
        <span>{days[days.length - 1]?.day}</span>
      </div>
    </div>
  );
}

function Donut({ rows, locale }: { rows: Array<{ label: string; value: number }>; locale: 'ar' | 'en' }) {
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  if (total === 0) return null;
  const colours = ['#1d5c3a', '#c9772f', '#3f6f8a', '#8a6d3f', '#7a4a6b'];
  let offset = 0;
  return (
    <div className="rep__donut">
      <svg viewBox="0 0 42 42" role="img" aria-label={locale === 'ar' ? 'توزيع الحسابات' : 'Accounts by role'}>
        {rows.map((row, index) => {
          const share = (row.value / total) * 100;
          const circle = (
            <circle
              key={row.label}
              cx="21"
              cy="21"
              r="15.9"
              fill="transparent"
              stroke={colours[index % colours.length]}
              strokeWidth="7"
              strokeDasharray={`${share} ${100 - share}`}
              strokeDashoffset={25 - offset}
            />
          );
          offset += share;
          return circle;
        })}
      </svg>
      <ul className="rep__legend">
        {rows.map((row, index) => (
          <li key={row.label}>
            <span className="rep__dot" style={{ background: colours[index % colours.length] }} />
            {row.label} <b>{formatNumber(row.value, locale)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AdminReportsPage() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [window, setWindow] = useState<7 | 30 | 0>(30);
  const [data, setData] = useState<Reports | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    catalogRequest<Reports>(`/admin/reports?window=${window}`)
      .then(setData)
      .catch(() => setError(L('مقدرناش نجيب الأرقام.', 'Could not read the numbers.')));
  }, [window]);

  const word = (bucket: Bucket) => {
    const key = bucket.status ?? bucket.role ?? '';
    const pair = STATUS_WORDS[key] ?? ROLE_WORDS[key];
    return pair ? pair[locale === 'ar' ? 0 : 1] : key;
  };
  const empty = <p className="rep__empty">{L('مفيش بيانات في الفترة دي.', 'No data in this period.')}</p>;

  return (
    <section className="rep">
      <header className="rep__head">
        <div>
          <h2 className="rep__title">{L('التقارير', 'Reports')}</h2>
          <p className="rep__sub">
            {L('كل رقم هنا مقروء من الجداول الآن.', 'Every figure here is read from the tables just now.')}
            {data?.oldestRow && ` · ${L('من', 'from')} ${data.oldestRow}`}
          </p>
        </div>
        <div className="rep__windows" role="group" aria-label={L('الفترة', 'Period')}>
          {([[7, L('٧ أيام', '7 days')], [30, L('٣٠ يوم', '30 days')], [0, L('الكل', 'All')]] as const).map(([value, label]) => (
            <button key={value} type="button" className={window === value ? 'is-on' : ''} onClick={() => setWindow(value)}>
              {label}
            </button>
          ))}
        </div>
      </header>

      {error && <p className="rep__empty">{error}</p>}
      {!data && !error && <p className="rep__empty">{L('بنقرا الأرقام…', 'Reading the numbers…')}</p>}

      {data && (
        <div className="rep__grid">
          <article className="rep__card">
            <h3>{L('الحسابات', 'Accounts')}</h3>
            {data.accounts.byRole.length === 0 ? empty : (
              <Donut rows={data.accounts.byRole.map((row) => ({ label: word(row), value: row.count }))} locale={locale} />
            )}
            <p className="rep__note">
              {L('طلبة متوثقين', 'Verified students')}: {formatNumber(data.accounts.students.verified, locale)} /{' '}
              {formatNumber(data.accounts.students.total, locale)}
            </p>
          </article>

          <article className="rep__card">
            <h3>{L('تسجيلات يوم بيوم', 'Signups per day')}</h3>
            <Line days={data.accounts.signupsPerDay} locale={locale} />
            <p className="rep__note">
              {L('إجمالي في الفترة', 'Total in the period')}:{' '}
              {formatNumber(data.accounts.signupsPerDay.reduce((sum, day) => sum + day.signups, 0), locale)}
            </p>
          </article>

          <article className="rep__card">
            <h3>{L('العروض', 'Offers')}</h3>
            {data.offers.byStatus.length === 0 ? empty : <Bars rows={data.offers.byStatus.map((row) => ({ label: word(row), value: row.count }))} locale={locale} />}
            <p className="rep__note">
              {L('متوسط السعر', 'Average price')}: {data.offers.averagePrice ? formatMoney(data.offers.averagePrice, locale) : L('مفيش', 'none')}
            </p>
          </article>

          <article className="rep__card">
            <h3>{L('حجوزات الرحلات', 'Ride bookings')}</h3>
            {data.rides.bookingsByStatus.length === 0 ? empty : <Bars rows={data.rides.bookingsByStatus.map((row) => ({ label: word(row), value: row.count }))} locale={locale} />}
            {data.rides.occupancy.length > 0 && (
              <ul className="rep__occ">
                {data.rides.occupancy.slice(0, 5).map((trip) => (
                  <li key={trip.route + trip.departAt}>
                    <span>{trip.route}</span>
                    <span className="rep__occtrack">
                      <span
                        className="rep__occfill"
                        style={{ inlineSize: `${trip.total > 0 ? Math.min(100, (trip.booked / trip.total) * 100) : 0}%` }}
                      />
                    </span>
                    <span className="rep__occvalue">
                      {trip.booked}/{trip.total}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </article>

          <article className="rep__card">
            <h3>{L('الأوردرات', 'Orders')}</h3>
            {data.orders.byStatus.length === 0 ? empty : <Bars rows={data.orders.byStatus.map((row) => ({ label: word(row), value: row.count }))} locale={locale} />}
            <p className="rep__note">
              {L('متوسط الأوردر', 'Average order')}: {data.orders.averageValue ? formatMoney(data.orders.averageValue, locale) : L('مفيش', 'none')}
            </p>
          </article>

          <article className="rep__card">
            <h3>{L('السكن', 'Housing')}</h3>
            {data.housing.unitsByStatus.length === 0 ? empty : <Bars rows={data.housing.unitsByStatus.map((row) => ({ label: word(row), value: row.count }))} locale={locale} />}
            <p className="rep__note">
              {L('طلبات السكن في الفترة', 'Housing requests in the period')}:{' '}
              {formatNumber(data.housing.requestsByStatus.reduce((sum, row) => sum + row.count, 0), locale)}
            </p>
          </article>

          <article className="rep__card">
            <h3>{L('الفلوس', 'Money')}</h3>
            <p className="rep__big">{data.money.sales ? formatMoney(data.money.sales, locale) : L('مفيش بيانات', 'No data')}</p>
            <p className="rep__note">{L('إجمالي الأوردرات المكتملة في الفترة', 'Completed order value in the period')}</p>
            <p className="rep__note">
              {L('أكواد الخصم', 'Discount codes')}: {formatNumber(data.money.codes.issued, locale)} {L('صادر', 'issued')} ·{' '}
              {formatNumber(data.money.codes.redeemed, locale)} {L('مستخدم', 'used')} ·{' '}
              {formatMoney(data.money.codes.feeOwed, locale)} {L('مستحق', 'owed')}
            </p>
          </article>

          <article className="rep__card">
            <h3>{L('التقييمات والشكاوى', 'Reviews and complaints')}</h3>
            {data.reviews.length === 0 ? empty : (
              <ul className="rep__list">
                {data.reviews.map((row) => (
                  <li key={row.targetType}>
                    <span>{row.targetType}</span>
                    <b>{row.average ?? '—'} / 5</b>
                    <span className="rep__note">{formatNumber(row.count, locale)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="rep__note">
              {L('شكاوى مفتوحة', 'Open complaints')}:{' '}
              {formatNumber(data.complaints.filter((row) => row.status === 'OPEN').reduce((sum, row) => sum + row.count, 0), locale)}
            </p>
          </article>

          <article className="rep__card rep__card--wide">
            <h3>{L('أكتر المحلات بيعًا', 'Best selling shops')}</h3>
            {data.offers.topShops.length === 0 ? empty : (
              <ul className="rep__list">
                {data.offers.topShops.map((shop) => (
                  <li key={shop.name}>
                    <span>{shop.name}</span>
                    <b>{formatNumber(shop.orders, locale)}</b>
                    <span className="rep__note">{shop.value ? formatMoney(shop.value, locale) : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </article>
        </div>
      )}
    </section>
  );
}
