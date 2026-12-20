import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { api, ApiRequestError, type StudentDashboard } from '../../lib/api';
import { formatDay, formatLongDay, formatMoney, formatNumber, isolate } from '../../lib/format';
import { api as apiClient } from '../../lib/api';
import { placeLabel } from '../../lib/places';
import { StudentPicks } from '../../components/student/StudentPicks';

const RESERVATION_STATUS: Record<string, [string, string]> = {
  REQUESTED: ['مستني تأكيد المكان', 'Waiting on the place'],
  CONFIRMED: ['متأكد', 'Confirmed'],
  SEATED: ['قاعدين', 'Seated'],
  DECLINED: ['المكان اعتذر', 'Declined'],
  CANCELLED_BY_STUDENT: ['اتلغى', 'Cancelled'],
  CANCELLED_BY_RESTAURANT: ['المكان لغاه', 'Cancelled by the place'],
  NO_SHOW: ['محدش جه', 'No show'],
  COMPLETED: ['خلص', 'Done'],
};

const BOOKING_STATUS: Record<string, [string, string]> = {
  REQUESTED: ['مستني رد السائق', 'Waiting on the driver'],
  ACCEPTED: ['مؤكد', 'Confirmed'],
};
const HOUSING_STATUS: Record<string, [string, string]> = {
  SUBMITTED: ['اتبعت لصاحب العقار', 'Sent to the owner'],
  VIEWED: ['صاحب العقار شافه', 'Seen by the owner'],
  ACCEPTED: ['مقبول', 'Accepted'],
};
const ORDER_STATUS: Record<string, [string, string]> = {
  NEW: ['وصل للمطعم', 'With the restaurant'],
  ACCEPTED: ['المطعم قبله', 'Accepted'],
  PREPARING: ['بيتجهز', 'Preparing'],
  READY: ['جاهز للاستلام', 'Ready to collect'],
  OUT_FOR_DELIVERY: ['في الطريق', 'On the way'],
};

function clock(iso: string, locale: 'ar' | 'en'): { time: string; meridiem: string } {
  const date = new Date(iso);
  const parts = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(date);
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '';
  const dayPeriod = parts.find((part) => part.type === 'dayPeriod')?.value ?? '';
  const morning = /^(am|a\.m\.)$/i.test(dayPeriod.trim()) || dayPeriod.includes('ص');
  const meridiem = morning ? (locale === 'ar' ? 'ص' : 'am') : locale === 'ar' ? 'م' : 'pm';
  return { time: `${hour}:${minute}`, meridiem };
}

function greeting(locale: 'ar' | 'en'): string {
  const hour = new Date().getHours();
  if (hour < 12) return locale === 'ar' ? 'صباح الخير' : 'Good morning';
  if (hour < 17) return locale === 'ar' ? 'مساء الخير' : 'Good afternoon';
  return locale === 'ar' ? 'مساء الخير' : 'Good evening';
}

type DayItem = { key: string; when: string | null; title: string; meta: string; state: string };

export function StudentDayPage() {
  const { locale, toggleLocale } = useLocale();
  const { state: authState, signOut } = useAuth();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [state, setState] = useState<{
    status: 'loading' | 'ready' | 'error';
    data?: StudentDashboard;
    message?: string;
  }>({ status: 'loading' });
  const [saved, setSaved] = useState<Array<{
    id: string;
    targetType: string;
    targetId: string;
    title: string | null;
    subtitle: string | null;
    price: string | null;
    available: boolean;
  }> | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .favorites()
      .then((result) => !cancelled && setSaved(result.favorites))
      .catch(() => !cancelled && setSaved([]));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .studentDashboard()
      .then((data) => {
        if (!cancelled) setState({ status: 'ready', data });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({
          status: 'error',
          message: error instanceof ApiRequestError ? error.message : L('حصل خطأ', 'Something went wrong'),
        });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [reservations, setReservations] = useState<Awaited<ReturnType<typeof apiClient.myReservations>>['reservations']>([]);
  useEffect(() => {
    let alive = true;
    apiClient
      .myReservations()
      .then((answer) => {
        if (alive) setReservations(answer.reservations);
      })
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, []);

  const data = state.data;
  const nextRide = data?.bookings.find((booking) => booking.status === 'ACCEPTED') ?? data?.bookings[0] ?? null;
  const activeOrder = data?.orders.find((order) => order.status !== 'COMPLETED') ?? null;
  const housing = data?.housing[0] ?? null;
  const account = authState.status === 'signedIn' ? authState.me.user : null;
  const firstName = (data?.account.fullName ?? account?.fullName ?? '').split(' ')[0];

  // The anchor carries the next ride, so the day starts from what comes after it.
  const items: DayItem[] = [];
  if (activeOrder) {
    const at = clock(activeOrder.createdAt, locale);
    items.push({
      key: `order-${activeOrder.id}`,
      when: `${at.time} ${at.meridiem}`,
      title: activeOrder.business,
      meta: L(
        `${activeOrder.itemCount} صنف · ${formatMoney(activeOrder.total, locale)}`,
        `${activeOrder.itemCount} item${activeOrder.itemCount === 1 ? '' : 's'} · ${formatMoney(activeOrder.total, locale)}`,
      ),
      state: ORDER_STATUS[activeOrder.status]?.[locale === 'ar' ? 0 : 1] ?? activeOrder.status,
    });
  }

  return (
    <div className="day">
      <header className="day__top">
        <Link className="day__mark" to="/">
          {L('سهل', 'SAHL')}
        </Link>
        <div className="day__topside">
          <button type="button" className="day__lang" onClick={toggleLocale}>
            {locale === 'ar' ? 'EN' : 'AR'}
          </button>
          <button type="button" className="day__signout" onClick={() => void signOut()}>
            {L('خروج', 'Sign out')}
          </button>
        </div>
      </header>

      <main className="day__body">
        {state.status === 'loading' && <p className="day__state">{L('بنجهز يومك', 'Reading your day')}</p>}
        {state.status === 'error' && <p className="day__state day__state--error">{state.message}</p>}

        {data && (
          <>
            <p className="day__date">{formatDay(data.account.memberSince, locale) === '' ? '' : new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}</p>
            <h1 className="day__hello">
              {locale === 'ar' ? `${greeting(locale)}، ${firstName}` : greeting(locale)}
            </h1>
            {locale === 'en' && <p className="day__name">{isolate(data.account.fullName)}</p>}

            <section className="day__anchor" aria-label={L('الرحلة القادمة', 'Your next ride')}>
              {nextRide ? (
                <>
                  <p className="day__anchorlabel">{L('الرحلة القادمة', 'Your next ride')}</p>
                  <p className="day__time">
                    {clock(nextRide.departAt, locale).time}
                    <span className="day__meridiem">{clock(nextRide.departAt, locale).meridiem}</span>
                  </p>
                  <p className="day__route">
                    {nextRide.origin} <span className="day__routearrow">{locale === 'ar' ? '←' : '→'}</span>{' '}
                    {nextRide.destination}
                  </p>
                  <p className="day__anchormeta">
                    {formatLongDay(nextRide.departAt, locale)} · {L(`${nextRide.seats} مقعد`, `${nextRide.seats} seat`)} ·{' '}
                    {formatMoney(nextRide.totalAmount, locale)}
                  </p>
                  <p className="day__anchordriver">
                    <span className="day__anchorlabel-sm">{L('السائق', 'Driver')}</span>{' '}
                    {isolate(nextRide.driverName)}
                  </p>
                </>
              ) : (
                <>
                  <p className="day__anchorlabel">{L('مفيش رحلة', 'No ride yet')}</p>
                  <p className="day__time day__time--none">{L('فاضي', 'Free')}</p>
                  <p className="day__anchormeta">
                    {L(
                      'مفيش حجز على رحلة. شوف الرحلات اللي بتعدي على جامعتك.',
                      'No ride booked. See the rides that pass your university.',
                    )}
                  </p>
                </>
              )}
            </section>

            {items.length > 0 && (
              <section className="day__section">
                <h2 className="day__h2">{L('يومك', 'Your day')}</h2>
                <ol className="day__list">
                  {items.map((item) => (
                    <li key={item.key} className="day__item">
                      <span className="day__when">{item.when}</span>
                      <div className="day__what">
                        <p className="day__title">{item.title}</p>
                        <p className="day__meta">{item.meta}</p>
                        <p className="day__state-line">{item.state}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            <section className="day__money">
              <p className="day__moneylabel">{L('الصرف آخر 30 يوم', 'Spent in the last 30 days')}</p>
              <p className="day__moneyfig">{formatMoney(data.spend.total, locale)}</p>
              <p className="day__moneybreak">
                {L('حجوزات', 'Rides')} {formatMoney(data.spend.bookings, locale)} · {L('طلبات', 'Orders')}{' '}
                {formatMoney(data.spend.orders, locale)}
              </p>
            </section>

            {reservations.length > 0 && (
              <section className="day__section">
                <h2 className="day__h2">{L('حجوزات الترابيزات', 'Table bookings')}</h2>
                <ol className="day__list">
                  {reservations.slice(0, 4).map((row) => (
                    <li key={row.id} className="day__item">
                      <span className="day__when">
                        {clock(row.startsAt, locale).time} {clock(row.startsAt, locale).meridiem}
                      </span>
                      <div className="day__what">
                        <p className="day__title">{isolate(row.restaurant)}</p>
                        <p className="day__meta">
                          {formatLongDay(row.startsAt, locale)} · {L(`${row.partySize} أفراد`, `${row.partySize} people`)}
                          {row.table ? ` · ${L('ترابيزة', 'table')} ${row.table}` : ''}
                        </p>
                        <p className="day__state-line">
                          {RESERVATION_STATUS[row.status]?.[locale === 'ar' ? 0 : 1] ?? row.status}
                          {row.reference ? ` · ${row.reference}` : ''}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {housing && (
              <section className="day__section">
                <h2 className="day__h2">{L('طلب السكن', 'Housing request')}</h2>
                <div className={`day__housing ${housing.imageUrl ? 'has-photo' : ''}`}>
                  {housing.imageUrl && (
                    <img className="day__housingphoto" src={housing.imageUrl} alt={housing.title} loading="lazy" />
                  )}
                  <div>
                    <p className="day__title">{housing.title}</p>
                    <p className="day__meta">
                      {placeLabel(housing.area, locale)}
                      {locale === 'ar' ? '، ' : ', '}
                      {placeLabel(housing.city, locale)} · {formatMoney(housing.monthlyRent, locale)}{' '}
                      {L('في الشهر', 'a month')} · {L('اتطلب', 'asked')} {formatDay(housing.createdAt, locale)}
                    </p>
                    <p className="day__state-line">
                      {HOUSING_STATUS[housing.status]?.[locale === 'ar' ? 0 : 1] ?? housing.status}
                    </p>
                  </div>
                </div>
              </section>
            )}

            {data.notifications.length > 0 && (
              <section className="day__section">
                <h2 className="day__h2">
                  {L('آخر ما وصل', 'What arrived')}
                  {data.counts.unread > 0 && (
                    <span className="day__unread">{L(`${formatNumber(data.counts.unread, locale)} جديد`, `${formatNumber(data.counts.unread, locale)} new`)}</span>
                  )}
                </h2>
                <ul className="day__notes">
                  {data.notifications.slice(0, 3).map((note) => (
                    <li key={note.id} className={`day__note ${note.read ? '' : 'is-new'}`}>
                      <p className="day__notetitle">{locale === 'ar' ? note.titleAr : note.titleEn}</p>
                      <p className="day__meta">{locale === 'ar' ? note.bodyAr : note.bodyEn}</p>
                      <span className="day__notedate">{formatDay(note.createdAt, locale)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="day__section">
              <h2>{L('المحفوظات', 'Saved')}</h2>
              {saved !== null && saved.length === 0 && (
                <p className="day__muted">
                  {L(
                    'مفيش حاجة محفوظة. احفظ أي عرض من صفحة الكافيهات وهتلاقيه هنا.',
                    'Nothing saved yet. Save an offer from the cafes page and it lands here.',
                  )}
                </p>
              )}
              {saved !== null && saved.length > 0 && (
                <ul className="day__list">
                  {saved.map((item) => (
                    <li key={item.id} className="day__row">
                      <div>
                        <p className="day__rowtitle">{item.title ?? L('اتشال', 'Gone')}</p>
                        <p className="day__muted">
                          {item.subtitle ?? ''}
                          {item.price ? ` · ${formatMoney(item.price, locale)}` : ''}
                          {item.available ? '' : ` · ${L('مش متاح دلوقتي', 'not available now')}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="dsh__link"
                        onClick={async () => {
                          await api.removeFavorite(item.targetType, item.targetId);
                          setSaved((current) => (current ?? []).filter((row) => row.id !== item.id));
                        }}
                      >
                        {L('شيل', 'Remove')}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <StudentPicks />

            <nav className="day__foot" aria-label={L('بقية حسابك', 'The rest of your account')}>
              <Link to="/rides">{L('الرحلات', 'Rides')}</Link>
              <Link to="/housing">{L('السكن', 'Housing')}</Link>
              <Link to="/study-spots">{L('أماكن المذاكرة', 'Study spots')}</Link>
              <Link to="/offers">{L('العروض', 'Offers')}</Link>
              <Link to="/complaints">{L('الشكاوى', 'Complaints')}</Link>
              <Link to="/dashboard/verification">{L('حسابي', 'My account')}</Link>
            </nav>
          </>
        )}
      </main>
    </div>
  );
}
