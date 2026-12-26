import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { catalogRequest } from '../../lib/api';
import { Link } from 'react-router-dom';
import { formatMoney, formatNumber } from '../../lib/format';
import { statusText } from '../../lib/statusText';

/**
 * The reports page, sized for one person.
 *
 * The server answers from the session's own rows — a student sees their
 * bookings, a landlord their flats, a driver their trips, a shop its orders —
 * so nothing here can show someone else's numbers (owner, 22 Dec 2026).
 */

type Bucket = { status: string; count: number };
type Payload = {
  role: string;
  bookings?: Bucket[];
  orders?: Bucket[];
  spent?: string | null;
  codes?: { taken?: number; used?: number; issued?: number; fee?: string };
  places?: Array<{ label: string; count: number }>;
  units?: Bucket[];
  requests?: Bucket[];
  averageRent?: string | null;
  income?: string | null;
  trips?: Array<{ route: string; booked: number; total: number }>;
  revenue?: string | null;
  bestSellers?: Array<{ label: string; count: number }>;
  peakHours?: Array<{ label: string; count: number }>;
};

const WORDS: Record<string, [string, string]> = {
  COMPLETED: ['مكتمل', 'Done'],
  ACCEPTED: ['مقبول', 'Accepted'],
  REQUESTED: ['طلب', 'Asked'],
  /* Two different things wore one word: a student who cancelled and a driver
     who cancelled both read «ملغي», so a driver saw «ملغي ١» and «ملغي ٢» and
     could not tell which was which (owner, 25 Dec 2026). */
  CANCELLED_BY_STUDENT: ['الطالب لغى', 'Student cancelled'],
  CANCELLED_BY_DRIVER: ['أنت لغيت', 'You cancelled'],
  NO_SHOW: ['الطالب مجاش', 'No show'],
  REJECTED: ['مرفوض', 'Rejected'],
  FULL: ['مكتملة المقاعد', 'Full'],
  PREPARING: ['بيتجهز', 'Preparing'],
  OUT_FOR_DELIVERY: ['في الطريق', 'On the way'],
  NEW: ['جديد', 'New'],
  AVAILABLE: ['متاح', 'Available'],
  SUSPENDED: ['موقوف', 'Suspended'],
  SUBMITTED: ['مستني', 'Waiting'],
  VIEWED: ['اتشاف', 'Seen'],
  DECLINED: ['اترفض', 'Declined'],
  RENTED: ['متأجر', 'Rented'],
  UNAVAILABLE: ['مش متاح', 'Unavailable'],
};

/* A bar is a door: the status it counts opens the list filtered to that
   status, so the number and the rows are the same fact (owner, 23 Dec 2026). */
function Bars({ rows, locale, to }: { rows: Bucket[]; locale: 'ar' | 'en'; to?: string }) {
  const max = Math.max(...rows.map((row) => row.count), 1);
  return (
    <ul className="rrep__bars">
      {rows.map((row) => {
        const body = (
          <>
            <span>{statusText(WORDS, row.status, locale)}</span>
            <span className="rrep__track">
              <span className="rrep__fill" style={{ inlineSize: `${(row.count / max) * 100}%` }} />
            </span>
            <b>{formatNumber(row.count, locale)}</b>
          </>
        );
        return (
          <li key={row.status}>
            {to ? <Link className="rrep__barlink" to={`${to}?status=${row.status}`}>{body}</Link> : body}
          </li>
        );
      })}
    </ul>
  );
}

export function RoleReportsCard() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [data, setData] = useState<Payload | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    catalogRequest<Payload>('/me/reports').then(setData).catch(() => setFailed(true));
  }, []);

  if (failed) return null;
  if (!data) return <section className="rrep"><p className="rrep__empty">{L('بنقرا أرقامك…', 'Reading your numbers…')}</p></section>;

  const has = (rows?: Bucket[]) => (rows?.length ?? 0) > 0;
  const empty = <p className="rrep__empty">{L('مفيش بيانات لسه.', 'No data yet.')}</p>;

  return (
    <section className="rrep" aria-label={L('أرقامك', 'Your numbers')}>
      <h2 className="rrep__title">{L('أرقامك', 'Your numbers')}</h2>

      {data.role === 'STUDENT' && (
        <div className="rrep__grid">
          <Link className="rrep__card rrep__card--link" to="/dashboard/student/bookings">
            <h3>{L('حجوزاتك', 'Your bookings')}</h3>
            {has(data.bookings) ? <Bars rows={data.bookings!} locale={locale} to="/dashboard/student/bookings" /> : empty}
          </Link>
          <Link className="rrep__card rrep__card--link" to="/dashboard/student/orders">
            <h3>{L('أوردراتك', 'Your orders')}</h3>
            {has(data.orders) ? <Bars rows={data.orders!} locale={locale} to="/dashboard/student/orders" /> : empty}
            <p className="rrep__note">
              {L('إجمالي اللي دفعته (كل الوقت)', 'Total spent (all time)')}: {data.spent ? formatMoney(data.spent, locale) : L('مفيش', 'none')}
            </p>
          </Link>
          <Link className="rrep__card rrep__card--link" to="/dashboard/student/discounts">
            <h3>{L('أكواد الخصم', 'Discount codes')}</h3>
            {(data.codes?.taken ?? 0) === 0 ? (
              <p className="rrep__note">{L('مفيش أكواد لسه. أي كود بتاخده من كافيه بيبان هنا.', 'No codes yet. A code you take from a cafe shows here.')}</p>
            ) : (
              <>
                <p className="rrep__big">{formatNumber(data.codes!.taken ?? 0, locale)}</p>
                <p className="rrep__note">
                  {L('كود اتخد', 'taken')}
                  {(data.codes?.used ?? 0) > 0 ? ` · ${formatNumber(data.codes!.used ?? 0, locale)} ${L('اتستخدم', 'used')}` : ''}
                </p>
              </>
            )}
          </Link>
          <Link className="rrep__card rrep__card--link" to="/dashboard/student/places">
            <h3>{L('أكتر الأماكن اللي بتروحها', 'Where you go most')}</h3>
            {data.places && data.places.length > 0 ? (
              <ul className="rrep__list">
                {data.places.map((place) => (
                  <li key={place.label}>
                    <span>{place.label}</span>
                    <b>{formatNumber(place.count, locale)}</b>
                  </li>
                ))}
              </ul>
            ) : empty}
          </Link>
        </div>
      )}

      {data.role === 'PROPERTY_OWNER' && (
        <div className="rrep__grid">
          <div className="rrep__card">
            <h3>{L('وحداتك', 'Your units')}</h3>
            {has(data.units) ? <Bars rows={data.units!} locale={locale} /> : empty}
          </div>
          <div className="rrep__card">
            <h3>{L('الطلبات', 'Requests')}</h3>
            {has(data.requests) ? <Bars rows={data.requests!} locale={locale} /> : empty}
          </div>
          <div className="rrep__card">
            <h3>{L('متوسط الإيجار', 'Average rent')}</h3>
            <p className="rrep__big">{data.averageRent ? formatMoney(data.averageRent, locale) : L('مفيش', 'none')}</p>
            <p className="rrep__note">
              {L('الدخل من الطلبات المقبولة', 'Income from accepted requests')}: {data.income ? formatMoney(data.income, locale) : L('مفيش', 'none')}
            </p>
          </div>
        </div>
      )}

      {data.role === 'DRIVER' && (
        <div className="rrep__grid">
          <div className="rrep__card">
            <h3>{L('حجوزات رحلاتك', 'Bookings on your rides')}</h3>
            {has(data.bookings) ? <Bars rows={data.bookings!} locale={locale} /> : empty}
            <p className="rrep__note">
              {L('دخلك', 'Your income')}: {data.income ? formatMoney(data.income, locale) : L('مفيش', 'none')}
            </p>
          </div>
          <div className="rrep__card">
            <h3>{L('إشغال كل خط', 'Occupancy per route')}</h3>
            {data.trips && data.trips.length > 0 ? (
              <ul className="rrep__occ">
                {data.trips.map((trip) => (
                  <li key={trip.route}>
                    <span>{trip.route}</span>
                    <span className="rrep__track">
                      <span className="rrep__fill" style={{ inlineSize: `${trip.total > 0 ? Math.min(100, (trip.booked / trip.total) * 100) : 0}%` }} />
                    </span>
                    <b>{trip.booked}/{trip.total}</b>
                  </li>
                ))}
              </ul>
            ) : empty}
          </div>
        </div>
      )}

      {data.role === 'RESTAURANT_OWNER' && (
        <div className="rrep__grid">
          <div className="rrep__card">
            <h3>{L('أوردراتك', 'Your orders')}</h3>
            {has(data.orders) ? <Bars rows={data.orders!} locale={locale} /> : empty}
            <p className="rrep__note">
              {L('إجمالي المكتمل', 'Completed value')}: {data.revenue ? formatMoney(data.revenue, locale) : L('مفيش', 'none')}
            </p>
          </div>
          <div className="rrep__card">
            <h3>{L('الأكثر مبيعًا', 'Best sellers')}</h3>
            {data.bestSellers && data.bestSellers.length > 0 ? (
              <ul className="rrep__list">
                {data.bestSellers.map((item) => (
                  <li key={item.label}>
                    <span>{item.label}</span>
                    <b>{formatNumber(item.count, locale)}</b>
                  </li>
                ))}
              </ul>
            ) : empty}
          </div>
          <div className="rrep__card">
            <h3>{L('أوقات الذروة', 'Peak hours')}</h3>
            {data.peakHours && data.peakHours.length > 0 ? (
              <ul className="rrep__list">
                {data.peakHours.map((hour) => (
                  <li key={hour.label}>
                    <span>{hour.label}</span>
                    <b>{formatNumber(hour.count, locale)}</b>
                  </li>
                ))}
              </ul>
            ) : empty}
            <p className="rrep__note">
              {(data.codes?.issued ?? 0) === 0 ? (
                <>{L('مفيش أكواد اتاخدت الشهر ده.', 'No codes were taken this month.')}</>
              ) : (
                <>
                  {L('أكواد الخصم', 'Codes')}: {formatNumber(data.codes!.issued ?? 0, locale)} {L('صادر', 'issued')}
                  {(data.codes?.used ?? 0) > 0 ? ` · ${formatNumber(data.codes!.used ?? 0, locale)} ${L('مستخدم', 'used')}` : ''}
                  {data.codes?.fee ? ` · ${formatMoney(data.codes.fee, locale)} ${L('مستحق', 'owed')}` : ''}
                </>
              )}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
