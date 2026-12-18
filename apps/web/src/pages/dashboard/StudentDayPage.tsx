import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { api, ApiRequestError, type StudentDashboard } from '../../lib/api';
import { formatDateTime, formatDay, formatMoney, formatNumber } from '../../lib/format';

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

  const data = state.data;
  const nextRide = data?.bookings.find((booking) => booking.status === 'ACCEPTED') ?? data?.bookings[0] ?? null;
  const activeOrder = data?.orders.find((order) => order.status !== 'COMPLETED') ?? null;
  const housing = data?.housing[0] ?? null;
  const account = authState.status === 'signedIn' ? authState.me.user : null;
  const firstName = (data?.account.fullName ?? account?.fullName ?? '').split(' ')[0];

  const items: DayItem[] = [];
  if (nextRide) {
    const at = clock(nextRide.departAt, locale);
    items.push({
      key: `ride-${nextRide.id}`,
      when: `${at.time} ${at.meridiem}`,
      title: `${nextRide.origin} ${locale === 'ar' ? '←' : '→'} ${nextRide.destination}`,
      meta: L(
        `${nextRide.seats} مقعد · ${formatMoney(nextRide.totalAmount, locale)} · مع ${nextRide.driverName}`,
        `${nextRide.seats} seat · ${formatMoney(nextRide.totalAmount, locale)} · with ${nextRide.driverName}`,
      ),
      state: BOOKING_STATUS[nextRide.status]?.[locale === 'ar' ? 0 : 1] ?? nextRide.status,
    });
  }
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
              {greeting(locale)}، {firstName}
            </h1>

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
                    {formatDateTime(nextRide.departAt, locale)} ·{' '}
                    {L(`${nextRide.seats} مقعد`, `${nextRide.seats} seat`)} ·{' '}
                    {formatMoney(nextRide.totalAmount, locale)} · {L('مع', 'with')} {nextRide.driverName}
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

            {housing && (
              <section className="day__section">
                <h2 className="day__h2">{L('طلب السكن', 'Housing request')}</h2>
                <div className="day__housing">
                  {housing.imageUrl && (
                    <img className="day__housingphoto" src={housing.imageUrl} alt={housing.title} loading="lazy" />
                  )}
                  <div>
                    <p className="day__title">{housing.title}</p>
                    <p className="day__meta">
                      {housing.area}، {housing.city} · {formatMoney(housing.monthlyRent, locale)}{' '}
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

            <nav className="day__foot" aria-label={L('بقية حسابك', 'The rest of your account')}>
              <Link to="/rides">{L('الرحلات', 'Rides')}</Link>
              <Link to="/housing">{L('السكن', 'Housing')}</Link>
              <Link to="/study-spots">{L('أماكن المذاكرة', 'Study spots')}</Link>
              <Link to="/offers">{L('العروض', 'Offers')}</Link>
              <Link to="/dashboard/verification">{L('حسابي', 'My account')}</Link>
            </nav>
          </>
        )}
      </main>
    </div>
  );
}
