import { placeLabel } from '../../lib/places';
import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import { clock, dayLine } from '../../lib/opsText';
import { OpsSection, OpsEmpty } from '../../components/layout/OpsShell';

/**
 * What the desk can take down while it is live: a published unit and a ride
 * that is on sale. Both had an API and no screen, so a decision the product
 * promises could only be made with a database client.
 *
 * One section, one list. The panel used to render both blocks on every ops
 * section, so housing, transport, orders and study spots all showed the same
 * flat (owner, 22 Dec 2026). The section now decides what the desk reads.
 */
export function AdminOpsPanel({ section }: { section: 'housing' | 'transport' }) {
  const showUnits = section === 'housing';
  const showTrips = section === 'transport';
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [units, setUnits] = useState<Array<{ id: string; title: string; area: string; monthlyRent: string; owner: { fullName: string } }> | null>(null);
  const [trips, setTrips] = useState<Array<{ id: string; origin: string; destination: string; departAt: string; seatsTotal: number; seatsBooked: number; driver: { fullName: string } }> | null>(null);
  const [queue, setQueue] = useState<Array<{ id: string; title: string; area: string; monthlyRent: string; photos: number; owner: { fullName: string } }> | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [a, b, c] = await Promise.all([
        showUnits ? api.adminProperties('AVAILABLE') : Promise.resolve({ properties: [] }),
        showTrips ? api.adminTrips() : Promise.resolve({ trips: [] }),
        showUnits ? api.adminProperties('PENDING_REVIEW') : Promise.resolve({ properties: [] }),
      ]);
      setUnits(a.properties);
      setTrips(b.trips);
      setQueue(c.properties);
    } catch {
      setUnits([]);
      setTrips([]);
    }
  }, [showUnits, showTrips]);

  useEffect(() => {
    void load();
  }, [load]);

  async function suspendUnit(id: string) {
    if (reason.trim().length < 5) {
      setNote(L('اكتب سبب الإيقاف الأول (٥ حروف على الأقل).', 'Write the reason first (five characters at least).'));
      return;
    }
    setBusy(id);
    setNote(null);
    try {
      await api.adminPropertyStatus(id, { status: 'SUSPENDED', reason: reason.trim() });
      setReason('');
      await load();
      setNote(L('الوحدة اتوقفت، وصاحبها هيشوف السبب.', 'The unit is suspended and its owner sees the reason.'));
    } catch (caught) {
      setNote(caught instanceof ApiRequestError ? caught.message : L('الإيقاف ما تمّش.', 'The suspension did not go through.'));
    } finally {
      setBusy(null);
    }
  }

  /* The queue is the other half of the promise the owner's page makes: a unit
     sent for review is reviewed, and the answer reaches its owner. */
  async function decideUnit(id: string, status: 'AVAILABLE' | 'REJECTED') {
    const typed = reason.trim();
    if (typed.length < 5) {
      setNote(L('اكتب سبب القرار (٥ حروف على الأقل).', 'Write the reason (five characters at least).'));
      return;
    }
    setBusy(id);
    setNote(null);
    try {
      await api.adminPropertyStatus(id, { status, reason: typed });
      setReason('');
      await load();
      setNote(
        status === 'AVAILABLE'
          ? L('الوحدة اتنشرت، وصاحبها هيشوف القرار.', 'The unit is live and its owner sees the decision.')
          : L('الوحدة اترفضت، وصاحبها هيقرا السبب.', 'The unit was refused and its owner reads why.'),
      );
    } catch (caught) {
      setNote(caught instanceof ApiRequestError ? caught.message : L('القرار ما اتسجلش.', 'The decision did not save.'));
    } finally {
      setBusy(null);
    }
  }

  async function cancelTrip(id: string) {
    if (reason.trim().length < 5) {
      setNote(L('اكتب سبب الإلغاء الأول (٥ حروف على الأقل).', 'Write the reason first (five characters at least).'));
      return;
    }
    setBusy(id);
    setNote(null);
    try {
      await api.adminCancelTrip(id, reason.trim());
      setReason('');
      await load();
      setNote(L('الرحلة اتلغت، والحجوزات والدفع اتقفلوا معاها.', 'The ride is cancelled; its bookings and payments closed with it.'));
    } catch (caught) {
      setNote(caught instanceof ApiRequestError ? caught.message : L('الإلغاء ما تمّش.', 'The cancellation did not go through.'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      {showUnits && (
      <OpsSection
        title={L('سكن مستني المراجعة', 'Housing waiting for review')}
        note={L('صاحب الوحدة بيبعتها للمراجعة، ومحدش بيشوفها غير لما تتنشر من هنا.', 'An owner sends a unit for review; nobody sees it until it is published here.')}
      >
        <label className="ops__field">
          <span>{L('سبب القرار (صاحب الوحدة هيقراه)', 'The reason (the owner reads it)')}</span>
          <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} />
        </label>
        {queue === null && <p className="ops__state-line">{L('بنقرا الطابور…', 'Reading the queue…')}</p>}
        {queue !== null && queue.length === 0 && <OpsEmpty title={L('مفيش وحدات مستنية', 'Nothing waiting')} />}
        {queue !== null && queue.length > 0 && (
          <div className="ops__list">
            {queue.map((unit) => (
              <article className="ops__row" key={unit.id}>
                <div>
                  <p className="ops__rowtitle">{unit.title}</p>
                  <p className="ops__rowmeta">
                    {unit.area} · {formatMoney(unit.monthlyRent, locale)} · {unit.owner.fullName} ·{' '}
                    {unit.photos} {L('صورة', 'photos')}
                  </p>
                </div>
                <div className="ops__rowacts">
                  <button type="button" className="ops__act ops__act--solid" disabled={busy === unit.id} onClick={() => void decideUnit(unit.id, 'AVAILABLE')}>
                    {L('انشرها', 'Publish')}
                  </button>
                  <button type="button" className="ops__act" disabled={busy === unit.id} onClick={() => void decideUnit(unit.id, 'REJECTED')}>
                    {L('ارفضها', 'Refuse')}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
        {note && <p className="ops__note">{note}</p>}
      </OpsSection>
      )}

      {showUnits && (
      <OpsSection
        title={L('وحدات منشورة', 'Published units')}
        note={L('اللي الطلبة شايفينه دلوقتي. الإيقاف بياخده من الموقع فورًا.', 'What students see now. Suspending takes it off the site at once.')}
      >
        <label className="ops__field">
          <span>{L('السبب (صاحبه هيقراه)', 'The reason (its owner reads it)')}</span>
          <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} />
        </label>
        {units === null && <p className="ops__state-line">{L('بنقرا الوحدات…', 'Reading the units…')}</p>}
        {units !== null && units.length === 0 && <OpsEmpty title={L('مفيش وحدات منشورة', 'No published units')} />}
        {units !== null && units.length > 0 && (
          <div className="ops__list">
            {units.map((unit) => (
              <article className="ops__row" key={unit.id}>
                <div>
                  <p className="ops__rowtitle">{unit.title}</p>
                  <p className="ops__rowmeta">
                    {unit.area} · {formatMoney(unit.monthlyRent, locale)} · {unit.owner.fullName}
                  </p>
                </div>
                <button type="button" className="ops__act" disabled={busy === unit.id} onClick={() => void suspendUnit(unit.id)}>
                  {L('وقّفها', 'Suspend')}
                </button>
              </article>
            ))}
          </div>
        )}
        {note && <p className="ops__note">{note}</p>}
      </OpsSection>
      )}

      {showTrips && (
      <OpsSection
        title={L('رحلات معروضة', 'Rides on sale')}
        note={L('الإلغاء بيقفل حجوزاتها ودفعاتها.', 'Cancelling closes its bookings and their payments.')}
      >
        {trips === null && <p className="ops__state-line">{L('بنقرا الرحلات…', 'Reading the rides…')}</p>}
        {trips !== null && trips.length === 0 && <OpsEmpty title={L('مفيش رحلات معروضة', 'No rides on sale')} />}
        {trips !== null && trips.length > 0 && (
          <div className="ops__list">
            {trips.map((trip) => (
              <article className="ops__row" key={trip.id}>
                <div>
                  <p className="ops__rowtitle">
                    {placeLabel(trip.origin, locale)} {locale === 'ar' ? '←' : '→'} {placeLabel(trip.destination, locale)}
                  </p>
                  <p className="ops__rowmeta">
                    {dayLine(trip.departAt, locale)} · {clock(trip.departAt, locale).time} · {trip.seatsBooked}/{trip.seatsTotal} ·{' '}
                    {trip.driver.fullName}
                  </p>
                </div>
                <button type="button" className="ops__act" disabled={busy === trip.id} onClick={() => void cancelTrip(trip.id)}>
                  {L('الغيها', 'Cancel it')}
                </button>
              </article>
            ))}
          </div>
        )}
      </OpsSection>
      )}
    </>
  );
}
