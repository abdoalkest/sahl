import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError, type StudentDashboard } from '../../lib/api';
import { DashboardShell } from '../../components/layout/Shell';
import { ArrowForwardIcon } from '../../components/icons';

const BOOKING_STATUS: Record<string, [string, string]> = {
  REQUESTED: ['في انتظار السائق', 'Waiting on the driver'],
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
  READY: ['جاهز', 'Ready'],
  OUT_FOR_DELIVERY: ['في الطريق', 'On the way'],
};

function when(iso: string, locale: 'ar' | 'en'): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function day(iso: string, locale: 'ar' | 'en'): string {
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
    day: 'numeric',
    month: 'short',
  }).format(new Date(iso));
}

function egp(value: string | null, locale: 'ar' | 'en'): string {
  if (value === null) return '—';
  const amount = Number(value);
  const formatted = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
  return locale === 'ar' ? `${formatted} ج.م` : `EGP ${formatted}`;
}

type Lead = { kicker: string; headline: string; line: string; reference?: string; to?: string; action?: string };

/**
 * The one thing this student needs to know, in their own rows: a confirmed ride
 * first, then anything waiting on somebody, then the account step that unlocks
 * the rest. Written as a sentence, not a status pill.
 */
function leadFor(data: StudentDashboard, locale: 'ar' | 'en'): Lead {
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const confirmed = data.bookings.find((booking) => booking.status === 'ACCEPTED');
  if (confirmed) {
    return {
      kicker: L('رحلتك القادمة', 'Your next ride'),
      headline: `${confirmed.origin} ${locale === 'ar' ? '←' : '→'} ${confirmed.destination}`,
      line: L(
        `${when(confirmed.departAt, locale)} · ${confirmed.seats} مقعد · ${egp(confirmed.totalAmount, locale)} · المقعد مؤكد مع السائق`,
        `${when(confirmed.departAt, locale)} · ${confirmed.seats} seat · ${egp(confirmed.totalAmount, locale)} · confirmed with the driver`,
      ),
      reference: L('رقم الحجز ' + confirmed.reference, 'Booking ' + confirmed.reference),
    };
  }
  const waiting = data.bookings[0];
  if (waiting) {
    return {
      kicker: L('مستني رد السائق', 'Waiting on the driver'),
      headline: `${waiting.origin} ${locale === 'ar' ? '←' : '→'} ${waiting.destination}`,
      line: L(
        `طلبت ${waiting.seats} مقعد لرحلة ${when(waiting.departAt, locale)}. مش هتتحسب قبل ما السائق يوافق.`,
        `You asked for ${waiting.seats} seat on the ${when(waiting.departAt, locale)} ride. Nothing is charged until the driver accepts.`,
      ),
      reference: L('رقم الحجز ' + waiting.reference, 'Booking ' + waiting.reference),
    };
  }
  if (!data.account.emailVerified || !data.account.phoneVerified) {
    return {
      kicker: L('الخطوة اللي بعدها', 'The next step'),
      headline: L('أكد بريدك وتليفونك', 'Confirm your email and phone'),
      line: L(
        'الحجز وطلب السكن محتاجين حساب مؤكد. الخطوة دي بتاخد دقيقة.',
        'Booking a ride and requesting housing need a confirmed account. It takes a minute.',
      ),
      to: '/dashboard/verification',
      action: L('افتح حالة التوثيق', 'Open verification'),
    };
  }
  return {
    kicker: L('الخطوة اللي بعدها', 'The next step'),
    headline: L('مفيش حجز لسه', 'No ride booked yet'),
    line: L(
      'شوف الرحلات المتاحة من وإلى جامعتك، واطلب مقعد. مش هتدفع غير لما السائق يوافق.',
      'See the rides running to and from your university and ask for a seat. Nothing is charged until the driver accepts.',
    ),
    to: '/rides',
    action: L('شوف الرحلات', 'See the rides'),
  };
}

export function StudentDashboardPage() {
  const { locale } = useLocale();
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
  }, []);

  const data = state.data;
  const lead = data ? leadFor(data, locale) : null;

  return (
    <DashboardShell
      role="STUDENT"
      activeKey="overview"
      title={L('لوحتي', 'My dashboard')}
      subtitle={data ? L(`أهلًا ${data.account.fullName}`, `Welcome, ${data.account.fullName}`) : undefined}
    >
      <div className="dsh">
        {state.status === 'loading' && (
          <p className="dsh__state">{L('بنجهز لوحتك', 'Reading your account')}</p>
        )}
        {state.status === 'error' && (
          <p className="dsh__state dsh__state--error">{state.message}</p>
        )}

        {data && lead && (
          <>
            <section className="dsh__lead" aria-labelledby="dsh-lead-heading">
              <p className="dsh__kicker">{lead.kicker}</p>
              <h1 id="dsh-lead-heading" className="dsh__headline">
                {lead.headline}
              </h1>
              <p className="dsh__leadsay">{lead.line}</p>
              {lead.to && lead.action ? (
                <Link className="dsh__leadlink" to={lead.to}>
                  <span>{lead.action}</span>
                  <ArrowForwardIcon />
                </Link>
              ) : (
                <p className="dsh__leadref">{lead.reference}</p>
              )}
            </section>

            <section className="dsh__figures" aria-label={L('أرقام حسابك', 'Your numbers')}>
              <div className="dsh__figure">
                <span className="dsh__fig">{new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en-GB').format(data.counts.bookings)}</span>
                <span className="dsh__figlabel">{L('حجوزات نشطة', 'Active bookings')}</span>
              </div>
              <div className="dsh__figure">
                <span className="dsh__fig">{new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en-GB').format(data.counts.housing)}</span>
                <span className="dsh__figlabel">{L('طلبات سكن مفتوحة', 'Open housing requests')}</span>
              </div>
              <div className="dsh__figure">
                <span className="dsh__fig">{new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en-GB').format(data.counts.orders)}</span>
                <span className="dsh__figlabel">{L('طلبات عروض شغالة', 'Offer orders in progress')}</span>
              </div>
              <div className="dsh__figure">
                <span className="dsh__fig">{new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en-GB').format(data.counts.unread)}</span>
                <span className="dsh__figlabel">{L('إشعارات ما اتقريتش', 'Unread notifications')}</span>
              </div>
            </section>

            <section className="dsh__ledger">
              <header className="dsh__ledgerhead">
                <h2>{L('حجوزاتي في المواصلات', 'My rides')}</h2>
                <span className="dsh__ledgercount">
                  {data.bookings.length === 0
                    ? L('مفيش', 'None')
                    : L(`${data.bookings.length} نشط`, `${data.bookings.length} active`)}
                </span>
              </header>
              {data.bookings.length === 0 ? (
                <p className="dsh__empty">
                  {L(
                    'مفيش حجز على رحلة لحد دلوقتي. الرحلات اللي بتعدي على جامعتك بتظهر كل يوم.',
                    'No ride booked yet. The rides that pass your university are posted every day.',
                  )}
                </p>
              ) : (
                <ul className="dsh__rows">
                  {data.bookings.map((booking) => (
                    <li key={booking.id} className="dsh__row">
                      <div className="dsh__rowmain">
                        <p className="dsh__rowtitle">
                          {booking.origin} <span className="dsh__arrow">←</span> {booking.destination}
                        </p>
                        <p className="dsh__rowmeta">
                          {when(booking.departAt, locale)} · {L(`${booking.seats} مقعد`, `${booking.seats} seat`)}
                        </p>
                      </div>
                      <div className="dsh__rowside">
                        <span className="dsh__amount">{egp(booking.totalAmount, locale)}</span>
                        <span className="dsh__status">
                          {BOOKING_STATUS[booking.status]?.[locale === 'ar' ? 0 : 1] ?? booking.status}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="dsh__ledger">
              <header className="dsh__ledgerhead">
                <h2>{L('طلبات السكن', 'Housing requests')}</h2>
                <span className="dsh__ledgercount">
                  {data.housing.length === 0 ? L('مفيش', 'None') : L(`${data.housing.length} مفتوح`, `${data.housing.length} open`)}
                </span>
              </header>
              {data.housing.length === 0 ? (
                <p className="dsh__empty">
                  {L(
                    'مفيش طلب سكن مفتوح. العقارات القريبة من الجامعة بتظهر بالتفاصيل، والتواصل مع صاحب العقار بيفتح بعد الطلب.',
                    'No open housing request. Properties near the university are listed in detail, and the owner’s contact opens after you request.',
                  )}
                </p>
              ) : (
                <ul className="dsh__rows">
                  {data.housing.map((request) => (
                    <li key={request.id} className="dsh__row">
                      <div className="dsh__rowmain">
                        <p className="dsh__rowtitle">{request.title}</p>
                        <p className="dsh__rowmeta">
                          {request.area}، {request.city} · {L('اتطلب', 'Requested')} {day(request.createdAt, locale)}
                        </p>
                      </div>
                      <div className="dsh__rowside">
                        <span className="dsh__amount">
                          {egp(request.monthlyRent, locale)}
                          <span className="dsh__unit">{L('/ شهر', '/ month')}</span>
                        </span>
                        <span className="dsh__status">
                          {HOUSING_STATUS[request.status]?.[locale === 'ar' ? 0 : 1] ?? request.status}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="dsh__ledger">
              <header className="dsh__ledgerhead">
                <h2>{L('طلبات العروض', 'Offer orders')}</h2>
                <span className="dsh__ledgercount">
                  {data.orders.length === 0
                    ? L('مفيش', 'None')
                    : L(`${data.orders.length} طلب`, `${data.orders.length} order${data.orders.length === 1 ? '' : 's'}`)}
                </span>
              </header>
              {data.orders.length === 0 ? (
                <p className="dsh__empty">
                  {L(
                    'مفيش طلب على عرض. كل طلب بيبدأ من عرض نشاط موثّق، والسعر والحالة بيتسجلوا في سجل الطلب.',
                    'No order yet. Every order starts from a verified business’s offer, and the price and state are kept in the order record.',
                  )}
                </p>
              ) : (
                <ul className="dsh__rows">
                  {data.orders.map((order) => (
                    <li key={order.id} className="dsh__row">
                      <div className="dsh__rowmain">
                        <p className="dsh__rowtitle">{order.business}</p>
                        <p className="dsh__rowmeta">
                          {L(`${order.itemCount} صنف`, `${order.itemCount} item${order.itemCount === 1 ? '' : 's'}`)} ·{' '}
                          {day(order.createdAt, locale)} · {order.reference}
                        </p>
                      </div>
                      <div className="dsh__rowside">
                        <span className="dsh__amount">{egp(order.total, locale)}</span>
                        <span className="dsh__status">
                          {ORDER_STATUS[order.status]?.[locale === 'ar' ? 0 : 1] ?? order.status}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="dsh__ledger">
              <header className="dsh__ledgerhead">
                <h2>{L('آخر الإشعارات', 'Recent notifications')}</h2>
                <span className="dsh__ledgercount">
                  {data.counts.unread === 0 ? L('كله مقروء', 'All read') : L(`${data.counts.unread} جديد`, `${data.counts.unread} new`)}
                </span>
              </header>
              {data.notifications.length === 0 ? (
                <p className="dsh__empty">
                  {L(
                    'مفيش إشعارات. أي رد على حجز أو طلب سكن بيوصلك هنا.',
                    'No notifications. Any answer on a booking or a housing request arrives here.',
                  )}
                </p>
              ) : (
                <ul className="dsh__notes">
                  {data.notifications.map((notification) => (
                    <li key={notification.id} className={`dsh__note ${notification.read ? '' : 'is-new'}`}>
                      <span className="dsh__notedate">{day(notification.createdAt, locale)}</span>
                      <span className="dsh__notebody">
                        <strong>{locale === 'ar' ? notification.titleAr : notification.titleEn}</strong>
                        <span>{locale === 'ar' ? notification.bodyAr : notification.bodyEn}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </DashboardShell>
  );
}
