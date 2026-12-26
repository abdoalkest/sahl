import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { api, type DriverTripRow } from '../../lib/api';
import { formatMoney, formatNumber } from '../../lib/format';
import { OpsShell, OpsSection, OpsEmpty } from '../../components/layout/OpsShell';
import { TRIP, clock, dayLine, today, word } from '../../lib/opsText';
import { placeLabel } from '../../lib/places';

/**
 * Every ride the driver published, in one list.
 *
 * The dashboard carried the rides ahead and a number. A ride that had left, or
 * one the driver cancelled, had no screen at all — the counter said five and
 * four rows showed (owner, 25 Dec 2026).
 */
export function DriverRidesPage() {
  const { locale } = useLocale();
  const { state: authState } = useAuth();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [state, setState] = useState<{
    status: 'loading' | 'ready' | 'error';
    trips: DriverTripRow[];
    message?: string;
  }>({ status: 'loading', trips: [] });

  useEffect(() => {
    let cancelled = false;
    api
      .driverTrips()
      .then((data) => !cancelled && setState({ status: 'ready', trips: data.trips }))
      .catch((error: unknown) =>
        !cancelled &&
        setState({
          status: 'error',
          trips: [],
          message: error instanceof Error ? error.message : L('مش قادرين نقرا رحلاتك.', 'Could not read your rides.'),
        }),
      );
    return () => {
      cancelled = true;
    };
    // One read on mount: the page has no inputs, so nothing else can change it.
  }, []);

  const now = Date.now();
  const ahead = state.trips
    .filter((trip) => trip.status !== 'CANCELLED' && new Date(trip.departAt).getTime() > now)
    .sort((a, b) => new Date(a.departAt).getTime() - new Date(b.departAt).getTime());
  const past = state.trips.filter((trip) => trip.status !== 'CANCELLED' && new Date(trip.departAt).getTime() <= now);
  const cancelled = state.trips.filter((trip) => trip.status === 'CANCELLED');

  const account = authState.status === 'signedIn' ? authState.me.user : null;

  const row = (trip: DriverTripRow) => {
    const at = clock(trip.departAt, locale);
    return (
      <article className="ops__row" key={trip.id}>
        <p className="ops__rowwhen">
          {dayLine(trip.departAt, locale)} · {at.time} {at.meridiem}
        </p>
        <div>
          <p className="ops__rowtitle">
            {placeLabel(trip.origin, locale)} {locale === 'ar' ? '←' : '→'} {placeLabel(trip.destination, locale)}
          </p>
          <p className="ops__rowmeta">
            {L(
              `${formatNumber(trip.seatsBooked, locale)} من ${formatNumber(trip.seatsTotal, locale)} كرسي محجوز · الكرسي ${formatMoney(trip.seatPrice, locale)}`,
              `${formatNumber(trip.seatsBooked, locale)} of ${formatNumber(trip.seatsTotal, locale)} seats booked · ${formatMoney(trip.seatPrice, locale)} a seat`,
            )}
          </p>
          {trip.cancelledReason && <p className="ops__rowmeta">{L(`سبب الإلغاء: ${trip.cancelledReason}`, `Cancellation reason: ${trip.cancelledReason}`)}</p>}
          {trip.vehicle && (
            <p className="ops__rowmeta" dir="ltr">
              <bdi>{trip.vehicle.make} {trip.vehicle.model}</bdi>
              {' · '}
              <bdi>{trip.vehicle.plateNumber}</bdi>
            </p>
          )}
        </div>
        <div className="ops__rowend">
          <b>
            {trip.seatsBooked}/{trip.seatsTotal}
          </b>
          <span className="ops__pill ops__pill--quiet">{word(TRIP, trip.status, locale)}</span>
          {trip.bookings > 0 && (
            <span className="ops__rowmeta">
              {L(
                `${formatNumber(trip.bookings, locale)} حجز`,
                `${formatNumber(trip.bookings, locale)} ${trip.bookings === 1 ? 'booking' : 'bookings'}`,
              )}
            </span>
          )}
        </div>
      </article>
    );
  };

  return (
    <OpsShell
      eyebrow={L('لوحة السائق', 'Driver desk')}
      title={L('كل الرحلات', 'All rides')}
      meta={account ? <span>{account.fullName}</span> : <span>{today(locale)}</span>}
      initials={account ? account.fullName.slice(0, 1) : undefined}
    >
      <p className="ops__note">
        <Link className="ops__act" to="/dashboard/driver">
          {L('رجوع للوحة السائق', 'Back to the driver desk')}
        </Link>
      </p>

      {state.status === 'loading' && <p className="ops__state-line">{L('بنقرا رحلاتك…', 'Reading your rides…')}</p>}
      {state.status === 'error' && <p className="ops__error">{state.message}</p>}

      {state.status === 'ready' && state.trips.length === 0 && (
        <OpsEmpty
          title={L('مفيش رحلات لسه', 'No rides yet')}
          note={L('انشر أول رحلة من لوحة السائق، وهتلاقيها هنا.', 'Publish your first ride from the driver desk and it shows here.')}
        />
      )}

      {state.status === 'ready' && state.trips.length > 0 && (
        <>
          <div className="ops__figures">
            <div className="ops__fig">
              <p className="ops__figvalue">
                {formatNumber(ahead.length, locale)}
                <small>{L('رحلة', 'rides')}</small>
              </p>
              <p className="ops__figlabel">{L('قادمة', 'ahead')}</p>
            </div>
            <div className="ops__fig">
              <p className="ops__figvalue">
                {formatNumber(past.length, locale)}
                <small>{L('رحلة', 'rides')}</small>
              </p>
              <p className="ops__figlabel">{L('خلصت', 'finished')}</p>
            </div>
            <div className="ops__fig ops__fig--accent">
              <p className="ops__figvalue">
                {formatNumber(cancelled.length, locale)}
                <small>{L('رحلة', 'rides')}</small>
              </p>
              <p className="ops__figlabel">{L('ملغية', 'cancelled')}</p>
            </div>
          </div>

          <OpsSection title={L('قادمة', 'Ahead')} note={L('مرتبة بالأقرب', 'Soonest first')}>
            {ahead.length === 0 ? <OpsEmpty title={L('مفيش رحلات قدام', 'No rides ahead')} /> : <div className="ops__list">{ahead.map(row)}</div>}
          </OpsSection>

          <OpsSection title={L('خلصت', 'Finished')}>
            {past.length === 0 ? <OpsEmpty title={L('مفيش رحلات خلصت', 'No finished rides')} /> : <div className="ops__list">{past.map(row)}</div>}
          </OpsSection>

          <OpsSection title={L('ملغية', 'Cancelled')}>
            {cancelled.length === 0 ? (
              <OpsEmpty title={L('مفيش رحلات ملغية', 'No cancelled rides')} />
            ) : (
              <div className="ops__list">{cancelled.map(row)}</div>
            )}
          </OpsSection>
        </>
      )}
    </OpsShell>
  );
}
