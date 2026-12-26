import { RoleReportsCard } from '../../components/dashboard/RoleReportsCard';
import { WalletPanel } from '../../components/dashboard/WalletPanel';
import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { api, ApiRequestError, catalogRequest, type StudentDashboard } from '../../lib/api';
import { formatDay, formatLongDay, formatMoney, formatNumber, isolate } from '../../lib/format';
import { api as apiClient } from '../../lib/api';
import { placeLabel } from '../../lib/places';
import { StudentPicks } from '../../components/student/StudentPicks';
import { LanguageToggle, Logo } from '../../components/layout/Shell';
import { SearchIcon, UserIcon } from '../../components/icons';
import { StudentBar } from '../../components/layout/StudentBar';

/** The six places a student moves between, in their own words. */
/* The six places, with a short name for a phone: all six fit across 360px, so
   nothing is cut at the edge (owner, 23 Dec 2026). The long names stay on the
   desktop bar. */
const STUDENT_LINKS = [
  { to: '/', ar: 'الرئيسية', en: 'Home', shortAr: 'الرئيسية', shortEn: 'Home' },
  { to: '/housing', ar: 'السكن', en: 'Housing', shortAr: 'سكن', shortEn: 'Housing' },
  { to: '/cafes', ar: 'الكافيهات', en: 'Cafes', shortAr: 'كافيهات', shortEn: 'Cafes' },
  { to: '/offers', ar: 'العروض', en: 'Offers', shortAr: 'عروض', shortEn: 'Offers' },
  { to: '/transport', ar: 'المواصلات', en: 'Rides', shortAr: 'مواصلات', shortEn: 'Rides' },
  { to: '/study-spots', ar: 'أماكن المذاكرة', en: 'Study spots', shortAr: 'مذاكرة', shortEn: 'Study' },
] as const;


const HOUSING_STATUS: Record<string, [string, string]> = {
  SUBMITTED: ['اتبعت لصاحب العقار', 'Sent to the owner'],
  VIEWED: ['صاحب العقار شافه', 'Seen by the owner'],
  ACCEPTED: ['مقبول', 'Accepted'],
  REJECTED: ['مرفوض', 'Declined'],
  CANCELLED: ['ملغي', 'Cancelled'],
  EXPIRED: ['انتهت مدته', 'Expired'],
};
/* Every state the API can send, in both languages: an unknown one used to print
   its raw enum in the middle of an Arabic sentence ("NO-SHOW", "CANCELLED"). */
const RIDE_STATUS: Record<string, [string, string]> = {
  REQUESTED: ['مستني موافقة السواق', 'Waiting for the driver'],
  ACCEPTED: ['متأكد', 'Confirmed'],
  REJECTED: ['مرفوض', 'Declined'],
  CANCELLED: ['ملغي', 'Cancelled'],
  CANCELLED_BY_STUDENT: ['ملغي بطلبك', 'Cancelled by you'],
  CANCELLED_BY_DRIVER: ['السواق لغاه', 'Cancelled by the driver'],
  COMPLETED: ['خلص', 'Completed'],
  NO_SHOW: ['لم يحضر', 'No-show'],
  NO_SHOW_STUDENT: ['لم يحضر', 'No-show'],
};
function statusText(map: Record<string, [string, string]>, status: string, locale: 'ar' | 'en'): string {
  const entry = map[status];
  if (entry) return entry[locale === 'ar' ? 0 : 1];
  /* Never print a raw enum: say it is a state we do not have a word for yet. */
  return locale === 'ar' ? 'حالة محدّثة' : 'Updated state';
}
const ORDER_STATUS: Record<string, [string, string]> = {
  NEW: ['وصل للمطعم', 'With the restaurant'],
  ACCEPTED: ['المطعم قبله', 'Accepted'],
  PREPARING: ['بيتجهز', 'Preparing'],
  READY: ['جاهز للاستلام', 'Ready to collect'],
  OUT_FOR_DELIVERY: ['في الطريق', 'On the way'],
  /* An order that finished used to fall back to the first entry of this map,
     so a delivered order read "with the restaurant" again. */
  COMPLETED: ['اتسلّم', 'Delivered'],
  CANCELLED: ['اتلغى', 'Cancelled'],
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

  useEffect(() => {
    let alive = true;
  }, []);

  const data = state.data;
  /* Only an accepted booking is a ride. A request the driver has not answered
     used to fill this card and read as a confirmed seat. */
  /* The next ride is the soonest one that has not left yet. The API already
     filters by departure, and this guards the screen itself: a December trip
     must never sit at the top of a page read in a later month (review,
     23 Dec 2026). */
  const soonest = (list: typeof data extends undefined ? never : NonNullable<typeof data>['bookings']) =>
    [...list]
      .filter((booking) => booking.status === 'ACCEPTED' && new Date(booking.departAt).getTime() > Date.now() - 15 * 60 * 1000)
      .sort((a, b) => new Date(a.departAt).getTime() - new Date(b.departAt).getTime())[0] ?? null;
  const nextRide = data ? soonest(data.bookings) : null;
  const waitingRide = data?.bookings.find((booking) => booking.status === 'REQUESTED') ?? null;
  const refusedRide = data?.bookings.find((booking) => booking.status === 'REJECTED') ?? null;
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
      state: statusText(ORDER_STATUS, activeOrder.status, locale),
    });
  }

  return (
    <div className="day">
      <StudentBar />

      <main className="day__body">
      <UpcomingRides />


        {state.status === 'loading' && !data && <p className="day__state">{L('بنجهز يومك', 'Reading your day')}</p>}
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
                    {placeLabel(nextRide.origin, locale)} <span className="day__routearrow">{locale === 'ar' ? '←' : '→'}</span>{' '}
                    {placeLabel(nextRide.destination, locale)}
                  </p>
                  <p className="day__anchormeta">
                    {formatLongDay(nextRide.departAt, locale)} · {L(`${formatNumber(nextRide.seats, locale)} مقعد`, `${formatNumber(nextRide.seats, locale)} ${nextRide.seats === 1 ? 'seat' : 'seats'}`)} ·{' '}
                    {formatMoney(nextRide.totalAmount, locale)}
                  </p>
                  <p className="day__anchordriver">
                    <span className="day__anchorlabel-sm">{L('السائق', 'Driver')}</span>{' '}
                    {isolate(nextRide.driverName)}
                  </p>
                </>
              ) : waitingRide ? (
                <>
                  <p className="day__anchorlabel">{L('طلب مستني موافقة السواق', 'Waiting for the driver')}</p>
                  <p className="day__route">
                    {placeLabel(waitingRide.origin, locale)} <span className="day__routearrow">{locale === 'ar' ? '←' : '→'}</span>{' '}
                    {placeLabel(waitingRide.destination, locale)}
                  </p>
                  <p className="day__anchormeta">
                    {formatLongDay(waitingRide.departAt, locale)} · {L(`${formatNumber(waitingRide.seats, locale)} مقعد`, `${formatNumber(waitingRide.seats, locale)} ${waitingRide.seats === 1 ? 'seat' : 'seats'}`)} ·{' '}
                    {L('المقعد مش مؤكد لحد ما السواق يقبل.', 'The seat is not confirmed until the driver accepts.')}
                  </p>
                </>
              ) : refusedRide ? (
                <>
                  <p className="day__anchorlabel">{L('طلبك اترفض', 'Your request was declined')}</p>
                  <p className="day__anchormeta">
                    {L('السواق رفض الحجز، والكرسي مش محسوب عليك. شوف رحلة تانية.', 'The driver declined, so no seat is held for you. Look for another ride.')}
                  </p>
                </>
              ) : (
                <>
                  <p className="day__anchorlabel">{L('مفيش رحلة محجوزة', 'No ride booked')}</p>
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
                        {item.state ? <p className="day__state-line">{item.state}</p> : null}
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
                      {statusText(HOUSING_STATUS, housing.status, locale)}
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

            {/* The three choices left the profile: a flat is uploaded on the
                housing page, a car on the transport page, and a place is
                suggested where people look at places (owner, 22 Dec 2026). */}
            <StudentPicks />

            <nav className="day__foot" aria-label={L('بقية حسابك', 'The rest of your account')}>
              <Link to="/transport">{L('الرحلات', 'Rides')}</Link>
              <Link to="/housing">{L('السكن', 'Housing')}</Link>
              <Link to="/study-spots">{L('أماكن المذاكرة', 'Study spots')}</Link>
              <Link to="/offers">{L('العروض', 'Offers')}</Link>
              <Link to="/complaints">{L('الشكاوى', 'Complaints')}</Link>
              <Link to="/dashboard/verification">{L('حسابي', 'My account')}</Link>
            </nav>
          </>
        )}
        <WalletPanel />
      <RoleReportsCard />
      </main>
    </div>
  );
}

/**
 * The rides the student is about to take, with the code they read out at the
 * door. It is a reminder that lives on the page they open anyway, not a job
 * that has to run at a fixed hour: the platform has no cron on the free plan,
 * and a reminder nobody sees is not a reminder (owner, 23 Dec 2026).
 */
function UpcomingRides() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [rides, setRides] = useState<Array<{ id: string; reference: string; origin: string; destination: string; departAt: string; minutesLeft: number; boardingCode: string | null; boarded: boolean; seats: number }> | null>(null);

  useEffect(() => {
    let live = true;
    catalogRequest<{ rides: typeof rides extends null ? never : Array<{ id: string; reference: string; origin: string; destination: string; departAt: string; minutesLeft: number; boardingCode: string | null; boarded: boolean; seats: number }> }>('/me/rides/upcoming')
      .then((answer) => live && setRides(answer.rides))
      .catch(() => live && setRides([]));
    return () => {
      live = false;
    };
  }, []);

  if (!rides || rides.length === 0) return null;
  return (
    <section className="upcoming" aria-label={L('رحلاتك الجاية', 'Your next rides')}>
      <h2 className="upcoming__title">{L('رحلاتك الجاية', 'Your next rides')}</h2>
      <ul className="upcoming__list">
        {rides.map((ride) => (
          <li key={ride.id}>
            <p className="upcoming__route">{ride.origin} ← {ride.destination}</p>
            <p className="upcoming__meta">
              {formatLongDay(ride.departAt, locale)} · {ride.minutesLeft < 60
                ? L(`فاضل ${ride.minutesLeft} دقيقة`, `${ride.minutesLeft} min to go`)
                : L(`فاضل ${Math.round(ride.minutesLeft / 60)} ساعة`, `${Math.round(ride.minutesLeft / 60)} h to go`)}
            </p>
            <p className="upcoming__code">
              {ride.boarded
                ? L('اتسجل صعودك', 'Boarded')
                : ride.boardingCode
                  ? <>{L('كود الصعود', 'Boarding code')}: <b dir="ltr">{ride.boardingCode}</b></>
                  : L('الكود هيتولد قبل الرحلة', 'The code arrives before the ride')}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
