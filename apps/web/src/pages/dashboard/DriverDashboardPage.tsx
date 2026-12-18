import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { api, ApiRequestError, type DriverDashboard } from '../../lib/api';
import { formatMoney, moneyParts } from '../../lib/format';
import { OpsShell, OpsSection, OpsEmpty } from '../../components/layout/OpsShell';
import { BOOKING, TRIP, VERIFICATION, clock, dayLine, today, waited, word } from '../../lib/opsText';

export function DriverDashboardPage() {
  const { locale } = useLocale();
  const { state: authState } = useAuth();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [state, setState] = useState<{
    status: 'loading' | 'ready' | 'error';
    data?: DriverDashboard;
    message?: string;
  }>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    api
      .driverDashboard()
      .then((data) => !cancelled && setState({ status: 'ready', data }))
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
  const account = authState.status === 'signedIn' ? authState.me.user : null;
  const fullName = data?.driver.fullName ?? account?.fullName ?? '';
  const initials = fullName.trim().charAt(0) || 'س';
  const next = data?.rides[0] ?? null;
  const at = next ? clock(next.departAt, locale) : null;
  const verification = data?.driver.verificationStatus ?? 'NOT_SUBMITTED';

  const [tripForm, setTripForm] = useState({
    originLabel: 'طنطا',
    destinationLabel: 'جامعة طنطا',
    departAt: '',
    seatsTotal: '3',
    seatPrice: '20',
  });
  const [tripNote, setTripNote] = useState('');
  const [saving, setSaving] = useState(false);

  const publishTrip = async () => {
    setSaving(true);
    setTripNote('');
    try {
      const created = await api.createTrip({
        originLabel: tripForm.originLabel,
        destinationLabel: tripForm.destinationLabel,
        departAt: new Date(tripForm.departAt).toISOString(),
        seatsTotal: Number(tripForm.seatsTotal),
        seatPrice: tripForm.seatPrice,
      });
      await api.publishTrip(created.trip.id);
      setTripNote(L('الرحلة اتنشرت وظهرت للطلبة.', 'The ride is published and visible to students.'));
      const fresh = await api.driverDashboard();
      setState({ status: 'ready', data: fresh });
    } catch (error) {
      setTripNote(
        error instanceof ApiRequestError ? error.message : L('مش قادر أنشر الرحلة دلوقتي.', 'Could not publish that ride.'),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <OpsShell
      eyebrow={L('سواق · طنطا', 'Driver · Tanta')}
      title={fullName}
      initials={initials}
      meta={
        data ? (
          <>
            <span>{today(locale)}</span>
            {data.driver.vehicle && (
              <span>
                <b>{data.driver.vehicle.make} {data.driver.vehicle.model}</b>
                {' · '}
                {data.driver.vehicle.plateNumber}
                {' · '}
                {L(`${data.driver.vehicle.seats} كرسي`, `${data.driver.vehicle.seats} seats`)}
              </span>
            )}
          </>
        ) : (
          <span>{today(locale)}</span>
        )
      }
      status={{
        text: word(VERIFICATION, verification, locale),
        tone: verification === 'VERIFIED' ? 'ok' : verification === 'NOT_SUBMITTED' ? 'warn' : 'quiet',
        to: verification === 'VERIFIED' ? undefined : '/dashboard/verification',
      }}
    >
      {state.status === 'loading' && <p className="ops__state-line">{L('بنجهز صفحتك', 'Reading your page')}</p>}
      {state.status === 'error' && <p className="ops__error">{state.message}</p>}

      <OpsSection
        title={L('انشر رحلة', 'Publish a ride')}
        note={L(
          'حدد المشوار والوقت وعدد الكراسي والسعر. الرحلة مش بتظهر للطلبة غير لما تنشر.',
          'Set the route, time, seats and price. The ride stays hidden until you publish it.',
        )}
      >
        <div className="ops__form">
          <label>
            {L('من', 'From')}
            <input
              value={tripForm.originLabel}
              onChange={(event) => setTripForm({ ...tripForm, originLabel: event.target.value })}
            />
          </label>
          <label>
            {L('إلى', 'To')}
            <input
              value={tripForm.destinationLabel}
              onChange={(event) => setTripForm({ ...tripForm, destinationLabel: event.target.value })}
            />
          </label>
          <label>
            {L('الوقت', 'Departure')}
            <input
              type="datetime-local"
              value={tripForm.departAt}
              onChange={(event) => setTripForm({ ...tripForm, departAt: event.target.value })}
            />
          </label>
          <label>
            {L('كراسي', 'Seats')}
            <input
              type="number"
              min="1"
              max="8"
              value={tripForm.seatsTotal}
              onChange={(event) => setTripForm({ ...tripForm, seatsTotal: event.target.value })}
            />
          </label>
          <label>
            {L('سعر الكرسي', 'Price per seat')}
            <input
              value={tripForm.seatPrice}
              onChange={(event) => setTripForm({ ...tripForm, seatPrice: event.target.value })}
            />
          </label>
          <button className="ops__act ops__act--solid" type="button" disabled={saving} onClick={publishTrip}>
            {saving ? L('بنشر…', 'Publishing…') : L('انشر الرحلة', 'Publish the ride')}
          </button>
        </div>
        {tripNote && <p className="ops__note">{tripNote}</p>}
      </OpsSection>

      {data && (
        <div className="ops__two">
          <div className="ops__side">
            {next && at ? (
              <section className="ops__anchor" aria-label={L('الرحلة القادمة', 'Your next departure')}>
                <p className="ops__alabel">{L('الرحلة القادمة', 'Next departure')}</p>
                <h2 className="ops__atitle">
                  {next.origin} <span aria-hidden="true">←</span> {next.destination}
                </h2>
                <div className="ops__atime">
                  <b>{at.time}</b>
                  <span>
                    {at.meridiem} · {dayLine(next.departAt, locale)}
                  </span>
                </div>
                <p className="ops__aline">
                  {L(
                    `${next.seatsBooked} من ${next.seatsTotal} كرسي محجوز، والكرسي بـ${formatMoney(next.seatPrice, locale)}.`,
                    `${next.seatsBooked} of ${next.seatsTotal} seats booked, at ${formatMoney(next.seatPrice, locale)} a seat.`,
                  )}
                </p>
                <div className="ops__arow">
                  <a className="ops__act ops__act--solid" href="#rides">
                    {L('كل رحلاتك', 'All your rides')}
                  </a>
                  {verification !== 'VERIFIED' && (
                    <a className="ops__act" href="/dashboard/verification">
                      {L('ابعت التوثيق', 'Send verification')}
                    </a>
                  )}
                </div>
              </section>
            ) : (
              <OpsEmpty
                title={L('مفيش رحلات منشورة', 'No published rides')}
                note={L('انشر رحلة، والطلبة يحجزوا فيها من صفحة النقل.', 'Publish a ride and students can book seats on it.')}
              />
            )}

            <div className="ops__figures">
              <div className="ops__fig">
                <p className="ops__figvalue">
                  {data.counts.seats}
                  <small>{L('كرسي', 'seats')}</small>
                </p>
                <p className="ops__figlabel">{L('متباعين على رحلاتك', 'sold on your rides')}</p>
              </div>
              <div className="ops__fig">
                <p className="ops__figvalue">
                  {data.counts.upcoming}
                  <small>{L('رحلة', 'rides')}</small>
                </p>
                <p className="ops__figlabel">{L('منشورة وقدام', 'published ahead')}</p>
              </div>
              <div className="ops__fig ops__fig--accent">
                <p className="ops__figvalue">
                  {moneyParts(data.counts.earnings, locale).amount}
                  <small>{moneyParts(data.counts.earnings, locale).unit}</small>
                </p>
                <p className="ops__figlabel">{L('من الحجوزات المقبولة', 'from accepted bookings')}</p>
              </div>
            </div>
          </div>

          <div className="ops__main">
            <OpsSection
              title={L('طلبات الحجز', 'Booking requests')}
              note={L('بتظهر هنا أول ما الطالب يحجز', 'They land here the moment a student books')}
            >
              {data.requests.length === 0 ? (
                <OpsEmpty
                  title={L('مفيش طلبات مستنية منك', 'Nothing waiting on you')}
                  note={L(
                    'لما طالب يحجز كرسي على رحلة، الطلب يظهر هنا وتقدر تقبله أو ترفضه.',
                    'When a student books a seat on one of your rides, the request shows up here to accept or reject.',
                  )}
                />
              ) : (
                <div className="ops__list">
                  {data.requests.map((request) => (
                    <article className="ops__row" key={request.id}>
                      <p className="ops__rowwhen">{waited(request.createdAt, locale)}</p>
                      <div>
                        <p className="ops__rowtitle">
                          {request.student} · {request.origin} ← {request.destination}
                        </p>
                        <p className="ops__rowmeta">
                          {dayLine(request.departAt, locale)} · {clock(request.departAt, locale).time}{' '}
                          {clock(request.departAt, locale).meridiem} ·{' '}
                          {L(`${request.seats} كرسي`, `${request.seats} seat(s)`)} ·{' '}
                          {formatMoney(request.totalAmount, locale)}
                        </p>
                      </div>
                      <div className="ops__rowend">
                        <span className="ops__pill ops__pill--warn">{word(BOOKING, request.status, locale)}</span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </OpsSection>

            <OpsSection
              title={L('رحلاتك القادمة', 'Your rides ahead')}
              note={data.rides.length ? L(`${data.rides.length} رحلة`, `${data.rides.length} rides`) : undefined}
            >
              <div className="ops__list" id="rides">
                {data.rides.length === 0 && (
                  <OpsEmpty title={L('مفيش رحلات قدام', 'No rides ahead')} />
                )}
                {data.rides.map((ride) => {
                  const rideAt = clock(ride.departAt, locale);
                  return (
                    <article className="ops__row" key={ride.id}>
                      <p className="ops__rowwhen">
                        {dayLine(ride.departAt, locale)} · {rideAt.time} {rideAt.meridiem}
                      </p>
                      <div>
                        <p className="ops__rowtitle">
                          {ride.origin} ← {ride.destination}
                        </p>
                        <p className="ops__rowmeta">
                          {L(
                            `${ride.seatsBooked} من ${ride.seatsTotal} كرسي محجوز · الكرسي ${formatMoney(ride.seatPrice, locale)}`,
                            `${ride.seatsBooked} of ${ride.seatsTotal} seats booked · ${formatMoney(ride.seatPrice, locale)} a seat`,
                          )}
                        </p>
                      </div>
                      <div className="ops__rowend">
                        <b>
                          {ride.seatsBooked}/{ride.seatsTotal}
                        </b>
                        <span className="ops__pill ops__pill--quiet">{word(TRIP, ride.status, locale)}</span>
                      </div>
                    </article>
                  );
                })}
              </div>
            </OpsSection>
          </div>
        </div>
      )}
    </OpsShell>
  );
}
