import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError, type DriverDashboard } from '../../lib/api';
import { formatDateTime as when, formatDay as day, formatMoney as egp, formatNumber } from '../../lib/format';
import { DashboardShell } from '../../components/layout/Shell';

const RIDE_STATUS: Record<string, [string, string]> = {
  PUBLISHED: ['منشورة', 'Published'],
  FULL: ['مكتملة المقاعد', 'Full'],
};
const VERIFICATION: Record<string, [string, string]> = {
  NOT_SUBMITTED: ['توثيقك لسه ما اتبعتش', 'Your documents are not sent yet'],
  PENDING_REVIEW: ['توثيقك قيد المراجعة', 'Your documents are with the administration'],
  ADDITIONAL_DOCUMENTS_REQUIRED: ['الإدارة طلبت مستند', 'The administration asked for a document'],
  VERIFIED: ['توثيقك معتمد', 'Your documents are approved'],
  REJECTED: ['توثيقك مرفوض', 'Your documents were rejected'],
};

export function DriverDashboardPage() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const n = (value: number) => formatNumber(value, locale);
  // An Arabic-Indic zero is a dot at display size, so a zero is written as a word.
  const figure = (value: number) =>
    value === 0 ? (
      <span className="dsh__fig dsh__fig--none">{L('مفيش', 'None')}</span>
    ) : (
      <span className="dsh__fig">{n(value)}</span>
    );
  const [state, setState] = useState<{
    status: 'loading' | 'ready' | 'error';
    data?: DriverDashboard;
    message?: string;
  }>({ status: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.driverDashboard();
      setState({ status: 'ready', data });
    } catch (error) {
      setState({
        status: 'error',
        message: error instanceof ApiRequestError ? error.message : 'Unexpected error',
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(bookingId: string, decision: 'ACCEPT' | 'REJECT') {
    setBusy(bookingId);
    setNotice(null);
    try {
      await api.decideBooking(bookingId, decision);
      await load();
    } catch (error) {
      setNotice(error instanceof ApiRequestError ? error.message : 'Unexpected error');
    } finally {
      setBusy(null);
    }
  }

  const data = state.data;
  const nextRequest = data?.requests[0];
  const nextRide = data?.rides[0];

  return (
    <DashboardShell
      role="DRIVER"
      activeKey="overview"
      title={L('لوحة السائق', 'Driver dashboard')}
      subtitle={data ? L(`أهلًا ${data.driver.fullName}`, `Welcome, ${data.driver.fullName}`) : undefined}
    >
      <div className="dsh">
        {state.status === 'loading' && <p className="dsh__state">{L('بنجهز لوحتك', 'Reading your account')}</p>}
        {state.status === 'error' && <p className="dsh__state dsh__state--error">{state.message}</p>}

        {data && (
          <>
            <section className="dsh__lead">
              <p className="dsh__kicker">
                {nextRequest
                  ? L('طلب مستني ردك', 'A request waiting on you')
                  : nextRide
                    ? L('رحلتك القادمة', 'Your next ride')
                    : L('الخطوة اللي بعدها', 'The next step')}
              </p>
              {nextRequest ? (
                <>
                  <h1 className="dsh__headline">
                    {nextRequest.student}
                    <span className="dsh__headlinesay">
                      {' '}
                      {L('عايز', 'wants')} {nextRequest.seats === 1 ? L('مقعد', 'a seat') : L(`${nextRequest.seats} مقاعد`, `${nextRequest.seats} seats`)}
                    </span>
                  </h1>
                  <p className="dsh__leadsay">
                    {nextRequest.origin} {locale === 'ar' ? '←' : '→'} {nextRequest.destination} ·{' '}
                    {when(nextRequest.departAt, locale)} · {egp(nextRequest.totalAmount, locale)} ·{' '}
                    {L(`الطلب وصل ${day(nextRequest.createdAt, locale)}`, `asked on ${day(nextRequest.createdAt, locale)}`)}
                  </p>
                  {nextRequest.note && <p className="dsh__leadsay">«{nextRequest.note}»</p>}
                  <div className="dsh__leadactions">
                    <button
                      type="button"
                      className="dsh__action"
                      disabled={busy === nextRequest.id}
                      onClick={() => void decide(nextRequest.id, 'ACCEPT')}
                    >
                      {L('اقبل الطلب', 'Accept the request')}
                    </button>
                    <button
                      type="button"
                      className="dsh__action dsh__action--quiet"
                      disabled={busy === nextRequest.id}
                      onClick={() => void decide(nextRequest.id, 'REJECT')}
                    >
                      {L('اعتذر', 'Decline')}
                    </button>
                    <span className="dsh__leadref">{nextRequest.reference}</span>
                  </div>
                </>
              ) : nextRide ? (
                <>
                  <h1 className="dsh__headline">
                    {nextRide.origin} {locale === 'ar' ? '←' : '→'} {nextRide.destination}
                  </h1>
                  <p className="dsh__leadsay">
                    {when(nextRide.departAt, locale)} · {L(`${nextRide.seatsBooked} من ${nextRide.seatsTotal} مقعد محجوز`, `${nextRide.seatsBooked} of ${nextRide.seatsTotal} seats booked`)} ·{' '}
                    {egp(nextRide.seatPrice, locale)} {L('للمقعد', 'a seat')}
                  </p>
                  <p className="dsh__leadref">{VERIFICATION[data.driver.verificationStatus]?.[locale === 'ar' ? 0 : 1] ?? data.driver.verificationStatus}</p>
                </>
              ) : (
                <>
                  <h1 className="dsh__headline">{L('مفيش رحلة منشورة', 'No ride published yet')}</h1>
                  <p className="dsh__leadsay">
                    {L(
                      'الرحلة بتظهر للطلاب بعد ما توثيقك وتوثيق العربية يتعمدوا. انشر أول رحلة وهتلاقي الطلبات هنا.',
                      'A ride shows to students once your documents and the vehicle are approved. Publish your first ride and the requests arrive here.',
                    )}
                  </p>
                  <p className="dsh__leadref">{VERIFICATION[data.driver.verificationStatus]?.[locale === 'ar' ? 0 : 1] ?? data.driver.verificationStatus}</p>
                </>
              )}
              {notice && <p className="dsh__state dsh__state--error">{notice}</p>}
            </section>

            <section className="dsh__figures" aria-label={L('أرقامك', 'Your numbers')}>
              <div className="dsh__figure">
                {figure(data.counts.waiting)}
                <span className="dsh__figlabel">{L('طلبات مستنية ردك', 'Requests waiting on you')}</span>
              </div>
              <div className="dsh__figure">
                {figure(data.counts.upcoming)}
                <span className="dsh__figlabel">{L('رحلات قادمة', 'Upcoming rides')}</span>
              </div>
              <div className="dsh__figure">
                {figure(data.counts.seats)}
                <span className="dsh__figlabel">{L('مقاعد محجوزة', 'Seats booked')}</span>
              </div>
              <div className="dsh__figure">
                <span className="dsh__fig">{egp(data.counts.earnings, locale)}</span>
                <span className="dsh__figlabel">{L('قيمة الحجوزات المقبولة', 'Value of accepted bookings')}</span>
              </div>
            </section>

            <section className="dsh__ledger">
              <header className="dsh__ledgerhead">
                <h2>{L('طلبات الحجز', 'Booking requests')}</h2>
                <span className="dsh__ledgercount">
                  {data.requests.length === 0 ? L('مفيش', 'None') : L(`${data.requests.length} مستني`, `${data.requests.length} waiting`)}
                </span>
              </header>
              {data.requests.length === 0 ? (
                <p className="dsh__empty">
                  {L(
                    'مفيش طلب مستني ردك دلوقتي. أول ما طالب يطلب مقعد على رحلة من رحلاتك هيظهر هنا بطلبه.',
                    'No request is waiting on you. The moment a student asks for a seat on one of your rides it appears here with their request.',
                  )}
                </p>
              ) : (
                <ul className="dsh__rows">
                  {data.requests.map((request) => (
                    <li key={request.id} className="dsh__row">
                      <div className="dsh__rowmain">
                        <p className="dsh__rowtitle">{request.student}</p>
                        <p className="dsh__rowmeta">
                          {request.origin} {locale === 'ar' ? '←' : '→'} {request.destination} ·{' '}
                          {when(request.departAt, locale)} · {L(`${request.seats} مقعد`, `${request.seats} seat`)}
                        </p>
                      </div>
                      <div className="dsh__rowside">
                        <span className="dsh__amount">{egp(request.totalAmount, locale)}</span>
                        <button
                          type="button"
                          className="dsh__action dsh__action--small"
                          disabled={busy === request.id}
                          onClick={() => void decide(request.id, 'ACCEPT')}
                        >
                          {L('اقبل', 'Accept')}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="dsh__ledger">
              <header className="dsh__ledgerhead">
                <h2>{L('رحلاتي', 'My rides')}</h2>
                <span className="dsh__ledgercount">
                  {data.rides.length === 0 ? L('مفيش', 'None') : L(`${data.rides.length} منشورة`, `${data.rides.length} published`)}
                </span>
              </header>
              {data.rides.length === 0 ? (
                <p className="dsh__empty">
                  {L(
                    'مفيش رحلة منشورة. انشر مسار وموعد وسعر المقعد، والطلاب هيشوفوها.',
                    'No published ride. Publish a route, a time and a seat price, and students will see it.',
                  )}
                </p>
              ) : (
                <ul className="dsh__rows">
                  {data.rides.map((ride) => (
                    <li key={ride.id} className="dsh__row">
                      <div className="dsh__rowmain">
                        <p className="dsh__rowtitle">
                          {ride.origin} <span className="dsh__arrow">{locale === 'ar' ? '←' : '→'}</span> {ride.destination}
                        </p>
                        <p className="dsh__rowmeta">
                          {when(ride.departAt, locale)} · {L(`${ride.seatsBooked} من ${ride.seatsTotal} مقعد`, `${ride.seatsBooked} of ${ride.seatsTotal} seats`)}
                        </p>
                      </div>
                      <div className="dsh__rowside">
                        <span className="dsh__amount">
                          {egp(ride.seatPrice, locale)}
                          <span className="dsh__unit">{L('/ مقعد', '/ seat')}</span>
                        </span>
                        <span className="dsh__status">{RIDE_STATUS[ride.status]?.[locale === 'ar' ? 0 : 1] ?? ride.status}</span>
                      </div>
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
