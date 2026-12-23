import { useEffect, useState } from 'react';
import { catalogRequest } from '../../lib/api';
import { useLocale } from '../../i18n/LocaleContext';

/**
 * The times an owner is willing to show a place.
 *
 * A student books one of these instead of naming a time of their own, so a
 * viewing is an appointment two people agreed on. Deleting a slot someone has
 * booked is refused by the API: the answer there is to talk to the student
 * (owner, 23 Dec 2026).
 */

type Slot = {
  id: string;
  startsAt: string;
  endsAt: string;
  status: string;
  requests: Array<{ id: string; reference: string; status: string; student: { fullName: string } }>;
};

export function ViewingSlotsPanel({ propertyId }: { propertyId: string }) {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [when, setWhen] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => {
    catalogRequest<{ slots: Slot[] }>(`/provider/properties/${propertyId}/viewings`)
      .then((answer) => setSlots(answer.slots))
      .catch(() => setSlots([]));
  };

  useEffect(load, [propertyId]);

  const add = async () => {
    if (!when) return;
    setBusy(true);
    setNote('');
    try {
      const startsAt = new Date(when);
      const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
      await catalogRequest(`/provider/properties/${propertyId}/viewings`, {
        method: 'POST',
        body: JSON.stringify({ startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() }),
      });
      setWhen('');
      load();
    } catch {
      setNote(L('مش عارف أضيف الميعاد — جرّب تاني.', 'Could not add that time. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (slot: Slot) => {
    setBusy(true);
    setNote('');
    try {
      await catalogRequest(`/provider/viewings/${slot.id}`, { method: 'DELETE' });
      load();
    } catch {
      setNote(L('الميعاد ده محجوز — كلّم الطالب بدل ما تشيله.', 'That time is booked; talk to the student instead.'));
    } finally {
      setBusy(false);
    }
  };

  const stamp = (value: string) =>
    new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
      weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo',
    }).format(new Date(value));

  return (
    <div className="slots">
      <p className="slots__title">{L('مواعيد المعاينة', 'Viewing times')}</p>
      <div className="slots__add">
        <label>
          <span>{L('ميعاد جديد', 'New time')}</span>
          <input type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} />
        </label>
        <button type="button" className="slots__btn" disabled={busy || !when} onClick={() => void add()}>
          {L('ضيف', 'Add')}
        </button>
      </div>
      {note && <p className="slots__note">{note}</p>}
      {slots === null ? (
        <p className="slots__note">{L('بنقرا المواعيد…', 'Reading the times…')}</p>
      ) : slots.length === 0 ? (
        <p className="slots__note">{L('مفيش مواعيد مفتوحة. الطالب هيقدر يطلب ميعاد من عنده.', 'No open times. A student can still ask for one.')}</p>
      ) : (
        <ul className="slots__list">
          {slots.map((slot) => (
            <li key={slot.id}>
              <span>{stamp(slot.startsAt)}</span>
              <span className="slots__state">
                {slot.status === 'BOOKED'
                  ? L(`محجوز · ${slot.requests[0]?.student.fullName ?? ''}`, `Booked · ${slot.requests[0]?.student.fullName ?? ''}`)
                  : L('مفتوح', 'Open')}
              </span>
              <button type="button" disabled={busy} onClick={() => void remove(slot)}>
                {L('شيل', 'Remove')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
