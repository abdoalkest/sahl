import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { api, ApiRequestError, type DriverDashboard } from '../../lib/api';
import { formatMoney, formatNumber, moneyParts } from '../../lib/format';
import { OpsShell, OpsSection, OpsEmpty } from '../../components/layout/OpsShell';
import { VehiclesPanel } from './VehiclesPanel';
import { TRIP, VERIFICATION, clock, dayLine, today, waited, word } from '../../lib/opsText';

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

  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const [tripForm, setTripForm] = useState({
    originLabel: L('طنطا', 'Tanta'),
    destinationLabel: L('جامعة طنطا', 'Tanta University'),
    seatsTotal: '3',
    seatPrice: '20',
    day: String(tomorrow.getDate()),
    month: String(tomorrow.getMonth()),
    year: String(tomorrow.getFullYear()),
    hour: '8',
    minute: '0',
    meridiem: 'am' as 'am' | 'pm',
  });
  const [tripNote, setTripNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [askReasonFor, setAskReasonFor] = useState<string | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);

  /** One call for every answer the driver can give a booking. */
  async function answerBooking(
    id: string,
    decision: 'ACCEPT' | 'REJECT' | 'COMPLETE' | 'NO_SHOW' | 'CANCEL',
    reason?: string,
  ) {
    setDeciding(id);
    setAnswer(null);
    try {
      await api.decideBooking(id, decision, reason);
      const fresh = await api.driverDashboard();
      setState({ status: 'ready', data: fresh });
      setAskReasonFor(null);
      setReasonText('');
      setAnswer(
        decision === 'ACCEPT'
          ? L('قبلت الحجز، والطالب هيتبلغ.', 'Accepted. The student has been told.')
          : decision === 'REJECT'
            ? L('رفضت الحجز، والسبب راح للطالب.', 'Declined. The student got your reason.')
            : decision === 'COMPLETE'
              ? L('اتسجلت الرحلة مكتملة.', 'Marked complete.')
              : decision === 'NO_SHOW'
                ? L('اتسجل غياب، والطالب هيتبلغ.', 'Recorded as a no-show.')
                : L('الرحلة اتلغت والكرسي رجع متاح.', 'Cancelled, and the seat is free again.'),
      );
    } catch (error) {
      setAnswer(error instanceof ApiRequestError ? error.message : L('مقدرتش أنفذ الطلب', 'That did not go through'));
    } finally {
      setDeciding(null);
    }
  }

  // The date is built from the parts the driver picked, in their own language,
  // and read back to them in the same words before anything is published.
  const departAt = (() => {
    const hour = Number(tripForm.hour) % 12;
    const at = new Date(
      Number(tripForm.year),
      Number(tripForm.month),
      Number(tripForm.day),
      tripForm.meridiem === 'pm' ? hour + 12 : hour,
      Number(tripForm.minute),
    );
    return at;
  })();
  const departLine = `${dayLine(departAt.toISOString(), locale)} · ${clock(departAt.toISOString(), locale).time} ${
    clock(departAt.toISOString(), locale).meridiem
  }`;
  const monthName = (index: number) =>
    new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { month: 'long' }).format(
      new Date(Number(tripForm.year), index, 1),
    );
  const years = [new Date().getFullYear(), new Date().getFullYear() + 1];

  const publishTrip = async () => {
    if (Number.isNaN(departAt.getTime()) || departAt.getTime() <= Date.now()) {
      setTripNote(L('اختار وقت بعد دلوقتي عشان الرحلة تظهر للطلبة.', 'Pick a time after now so the ride can be booked.'));
      return;
    }
    if (!tripForm.seatPrice.trim() || Number(tripForm.seatPrice) <= 0) {
      setTripNote(L('حدد سعر الكرسي بالجنيه.', 'Set the price of a seat in pounds.'));
      return;
    }
    setSaving(true);
    setTripNote('');
    try {
      const created = await api.createTrip({
        originLabel: tripForm.originLabel,
        destinationLabel: tripForm.destinationLabel,
        departAt: departAt.toISOString(),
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
                <bdi>{data.driver.vehicle.plateNumber}</bdi>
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
        title={L('عربياتك', 'Your cars')}
        note={L(
          'عربية واحدة أو أكتر. تعديل بيانات العربية بيرجعها للمراجعة.',
          'One car or more. Editing a car sends it back for review.',
        )}
      >
        <VehiclesPanel />
      </OpsSection>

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
            {L('سعر الكرسي (جنيه)', 'Price a seat (EGP)')}
            <input
              inputMode="decimal"
              value={tripForm.seatPrice}
              onChange={(event) => setTripForm({ ...tripForm, seatPrice: event.target.value })}
            />
          </label>

          <div className="ops__form-wide ops__when">
            <span className="ops__whenlabel">{L('ميعاد الرحلة', 'When it leaves')}</span>
            <div className="ops__whenrow">
              <select
                aria-label={L('اليوم', 'Day')}
                value={tripForm.day}
                onChange={(event) => setTripForm({ ...tripForm, day: event.target.value })}
              >
                {Array.from({ length: 31 }, (_, index) => index + 1).map((day) => (
                  <option key={day} value={day}>
                    {formatNumber(day, locale)}
                  </option>
                ))}
              </select>
              <select
                aria-label={L('الشهر', 'Month')}
                value={tripForm.month}
                onChange={(event) => setTripForm({ ...tripForm, month: event.target.value })}
              >
                {Array.from({ length: 12 }, (_, index) => index).map((month) => (
                  <option key={month} value={month}>
                    {monthName(month)}
                  </option>
                ))}
              </select>
              <select
                aria-label={L('السنة', 'Year')}
                value={tripForm.year}
                onChange={(event) => setTripForm({ ...tripForm, year: event.target.value })}
              >
                {years.map((year) => (
                  <option key={year} value={year}>
                    {String(year)}
                  </option>
                ))}
              </select>
              <span className="ops__whendot" aria-hidden="true">
                ·
              </span>
              <select
                aria-label={L('الساعة', 'Hour')}
                value={tripForm.hour}
                onChange={(event) => setTripForm({ ...tripForm, hour: event.target.value })}
              >
                {Array.from({ length: 12 }, (_, index) => index + 1).map((hour) => (
                  <option key={hour} value={hour}>
                    {formatNumber(hour, locale)}
                  </option>
                ))}
              </select>
              <select
                aria-label={L('الدقيقة', 'Minute')}
                value={tripForm.minute}
                onChange={(event) => setTripForm({ ...tripForm, minute: event.target.value })}
              >
                {['0', '15', '30', '45'].map((minute) => (
                  <option key={minute} value={minute}>
                    {minute.padStart(2, '0')}
                  </option>
                ))}
              </select>
              <select
                aria-label={L('ص/م', 'am/pm')}
                value={tripForm.meridiem}
                onChange={(event) =>
                  setTripForm({ ...tripForm, meridiem: event.target.value === 'pm' ? 'pm' : 'am' })
                }
              >
                <option value="am">{L('ص', 'am')}</option>
                <option value="pm">{L('م', 'pm')}</option>
              </select>
            </div>
            <p className="ops__muted">{departLine}</p>
          </div>
        </div>
        <div className="ops__formfoot">
          <button className="ops__act ops__act--solid" type="button" disabled={saving} onClick={publishTrip}>
            {saving ? L('بنشر…', 'Publishing…') : L('انشر الرحلة', 'Publish the ride')}
          </button>
          <span className="ops__muted">
            {L('الرحلة متظهرش للطلبة غير لما تنشر.', 'The ride stays hidden until you publish it.')}
          </span>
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
                        {askReasonFor === request.id ? (
                          <div className="ops__answer">
                            <label className="ops__field">
                              <span>{L('السبب (الطالب هيشوفه)', 'Reason (the student sees it)')}</span>
                              <input
                                value={reasonText}
                                onChange={(event) => setReasonText(event.target.value)}
                                placeholder={L('مثال: الرحلة اتملت', 'e.g. the ride is full')}
                              />
                            </label>
                            <div className="ops__arow">
                              <button
                                type="button"
                                className="ops__act ops__act--solid"
                                disabled={deciding === request.id || reasonText.trim().length < 3}
                                onClick={() => answerBooking(request.id, 'REJECT', reasonText.trim())}
                              >
                                {L('تأكيد الرفض', 'Confirm decline')}
                              </button>
                              <button
                                type="button"
                                className="ops__act"
                                onClick={() => {
                                  setAskReasonFor(null);
                                  setReasonText('');
                                }}
                              >
                                {L('إلغاء', 'Back')}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="ops__arow">
                            <button
                              type="button"
                              className="ops__act ops__act--solid"
                              disabled={deciding === request.id}
                              onClick={() => answerBooking(request.id, 'ACCEPT')}
                            >
                              {L('قبول', 'Accept')}
                            </button>
                            <button
                              type="button"
                              className="ops__act"
                              disabled={deciding === request.id}
                              onClick={() => {
                                setAskReasonFor(request.id);
                                setReasonText('');
                              }}
                            >
                              {L('رفض', 'Decline')}
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </OpsSection>

            <OpsSection
              title={L('حجوزات مؤكدة', 'Confirmed seats')}
              note={L('سجّل إن الرحلة خلصت أو إن الطالب ما حضرش', 'Close the ride or record a no-show')}
            >
              {answer && <p className="ops__notice">{answer}</p>}
              {data.accepted.length === 0 ? (
                <OpsEmpty
                  title={L('مفيش حجوزات مؤكدة', 'Nothing confirmed yet')}
                  note={L(
                    'لما تقبل حجز، بيظهر هنا لحد ما تسجل إن الرحلة خلصت.',
                    'An accepted booking waits here until you close it out.',
                  )}
                />
              ) : (
                <div className="ops__list">
                  {data.accepted.map((booking) => (
                    <article className="ops__row" key={booking.id}>
                      <p className="ops__rowwhen">{dayLine(booking.departAt, locale)}</p>
                      <div>
                        <p className="ops__rowtitle">
                          {booking.student} · {booking.origin} ← {booking.destination}
                        </p>
                        <p className="ops__rowmeta">
                          {clock(booking.departAt, locale).time} {clock(booking.departAt, locale).meridiem} ·{' '}
                          {L(`${booking.seats} كرسي`, `${booking.seats} seat(s)`)} ·{' '}
                          <a href={`tel:${booking.phone}`} dir="ltr" style={{ display: 'inline-block' }}>
                            {booking.phone}
                          </a>
                        </p>
                      </div>
                      <div className="ops__rowend">
                        {askReasonFor === booking.id ? (
                          <div className="ops__answer">
                            <label className="ops__field">
                              <span>{L('السبب (الطالب هيشوفه)', 'Reason (the student sees it)')}</span>
                              <input
                                value={reasonText}
                                onChange={(event) => setReasonText(event.target.value)}
                                placeholder={L('مثال: الطالب ما ردش', 'e.g. no answer at pickup')}
                              />
                            </label>
                            <div className="ops__arow">
                              <button
                                type="button"
                                className="ops__act ops__act--solid"
                                disabled={deciding === booking.id || reasonText.trim().length < 3}
                                onClick={() => answerBooking(booking.id, 'NO_SHOW', reasonText.trim())}
                              >
                                {L('تأكيد الغياب', 'Confirm no-show')}
                              </button>
                              <button
                                type="button"
                                className="ops__act"
                                onClick={() => {
                                  setAskReasonFor(null);
                                  setReasonText('');
                                }}
                              >
                                {L('إلغاء', 'Back')}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="ops__arow">
                            <button
                              type="button"
                              className="ops__act ops__act--solid"
                              disabled={deciding === booking.id}
                              onClick={() => answerBooking(booking.id, 'COMPLETE')}
                            >
                              {L('خلصت', 'Completed')}
                            </button>
                            <button
                              type="button"
                              className="ops__act"
                              disabled={deciding === booking.id}
                              onClick={() => {
                                setAskReasonFor(booking.id);
                                setReasonText('');
                              }}
                            >
                              {L('غياب', 'No-show')}
                            </button>
                          </div>
                        )}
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
