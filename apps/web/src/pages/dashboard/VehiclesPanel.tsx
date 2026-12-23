import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError, type VehicleInput, type VehicleRow } from '../../lib/api';
import { VEHICLE_COLOR, VEHICLE_COLOR_CODES, VERIFICATION, word } from '../../lib/opsText';
import { ImageUpload } from '../../components/ui/ImageUpload';

/**
 * The driver's cars. A driver can run more than one car, and can correct a
 * plate or a colour. Anything that changes which car it is sends that car back
 * for review, so the screen says so before the driver saves.
 */
type Draft = {
  id: string | null;
  make: string;
  model: string;
  year: string;
  plateNumber: string;
  color: string;
  seats: string;
  photoUrl: string;
};

const EMPTY: Draft = { id: null, make: '', model: '', year: '', plateNumber: '', color: '', seats: '4', photoUrl: '' };

function draftOf(vehicle: VehicleRow): Draft {
  return {
    id: vehicle.id,
    make: vehicle.make,
    model: vehicle.model,
    year: vehicle.year ? String(vehicle.year) : '',
    plateNumber: vehicle.plateNumber,
    color: vehicle.color ?? '',
    seats: String(vehicle.seats),
    photoUrl: vehicle.photoUrl ?? '',
  };
}

export function VehiclesPanel() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [vehicles, setVehicles] = useState<VehicleRow[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .vehicles()
      .then((result) => !cancelled && setVehicles(result.vehicles))
      .catch(() => !cancelled && setVehicles([]));
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const body: VehicleInput = {
      make: draft.make.trim(),
      model: draft.model.trim(),
      year: draft.year.trim() ? Number(draft.year) : null,
      plateNumber: draft.plateNumber.trim(),
      color: draft.color.trim() || null,
      seats: Number(draft.seats),
      photoUrl: draft.photoUrl.trim() || null,
    };
    try {
      if (draft.id) {
        const result = await api.updateVehicle(draft.id, body);
        setVehicles((rows) => (rows ?? []).map((row) => (row.id === result.vehicle.id ? { ...row, ...result.vehicle } : row)));
        setNotice(
          result.vehicle.status === 'PENDING_REVIEW'
            ? L('اتحفظ. العربية رجعت للمراجعة لأن بياناتها اتغيرت.', 'Saved. The car is back in review because its details changed.')
            : L('اتحفظ.', 'Saved.'),
        );
      } else {
        const result = await api.addVehicle(body);
        setVehicles((rows) => [...(rows ?? []), { ...result.vehicle, trips: 0 }]);
        setNotice(L('العربية اتضافت وهي مستنية المراجعة.', 'The car is added and waiting for review.'));
      }
      setDraft(null);
    } catch (caught) {
      const message = caught instanceof ApiRequestError ? caught.message : L('مش قادرين نحفظ.', 'Could not save.');
      setError(
        caught instanceof ApiRequestError && caught.code === 'CONFLICT' && /plate/i.test(message)
          ? L('رقم اللوحة ده متسجل لعربية تانية.', 'That plate number is already on another car.')
          : message,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {vehicles === null && <p className="ops__state-line">{L('بنجيب عربياتك', 'Reading your cars')}</p>}
      {vehicles && vehicles.length === 0 && !draft && (
        <p className="ops__state-line">{L('مفيش عربية على حسابك لسه.', 'No car on your account yet.')}</p>
      )}

      {vehicles && vehicles.length > 0 && (
        <ul className="ops__list">
          {vehicles.map((vehicle) => (
            <li className="ops__row" key={vehicle.id}>
              {/* A car with no year says nothing; an em dash on its own line
                  only looked like something went missing. */}
              {vehicle.year ? <span className="ops__rowwhen">{vehicle.year}</span> : null}
              <div>
                <div className="ops__rowtitle">
                  {vehicle.make} {vehicle.model}
                  {vehicle.color ? (
                    <>
                      {' · '}
                      {VEHICLE_COLOR[vehicle.color]?.[locale === 'ar' ? 0 : 1] ?? vehicle.color}
                    </>
                  ) : null}
                </div>
                <div className="ops__rowmeta">
                  {/* A plate is written in Arabic letters inside a line that runs
                      the other way, so each value is isolated on its own. */}
                  <bdi>{vehicle.plateNumber}</bdi>
                  {' · '}
                  {L(`${vehicle.seats} كرسي`, `${vehicle.seats} seats`)}
                  {' · '}
                  {word(VERIFICATION, vehicle.status, locale)}
                </div>
              </div>
              <button
                type="button"
                className="ops__act"
                onClick={() => {
                  setDraft(draftOf(vehicle));
                  setNotice(null);
                  setError(null);
                }}
              >
                {L('تعديل', 'Edit')}
              </button>
            </li>
          ))}
        </ul>
      )}

      {notice && <p className="ops__state-line">{notice}</p>}
      {error && <p className="ops__error">{error}</p>}

      {draft ? (
        <form
          className="ops__form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
            noValidate
          >
          <label>
            {L('الماركة', 'Make')}
            <input value={draft.make} onChange={(e) => setDraft({ ...draft, make: e.target.value })} required minLength={2} maxLength={40} />
          </label>
          <label>
            {L('الموديل', 'Model')}
            <input value={draft.model} onChange={(e) => setDraft({ ...draft, model: e.target.value })} required maxLength={40} />
          </label>
          <label>
            {L('سنة الصنع', 'Year')}
            <input
              value={draft.year}
              onChange={(e) => setDraft({ ...draft, year: e.target.value })}
              inputMode="numeric"
              placeholder={L('اختياري', 'Optional')}
            />
          </label>
          <label>
            {L('رقم اللوحة', 'Plate number')}
            <input value={draft.plateNumber} onChange={(e) => setDraft({ ...draft, plateNumber: e.target.value })} required minLength={3} maxLength={20} />
          </label>
          <label>
            {L('اللون', 'Colour')}
            <select value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })}>
              <option value="">{L('مش محدد', 'Not set')}</option>
              {VEHICLE_COLOR_CODES.map((code) => (
                <option key={code} value={code}>
                  {VEHICLE_COLOR[code]?.[locale === 'ar' ? 0 : 1] ?? code}
                </option>
              ))}
            </select>
          </label>
          <label>
            {L('عدد الكراسي', 'Seats')}
            <input
              value={draft.seats}
              onChange={(e) => setDraft({ ...draft, seats: e.target.value })}
              inputMode="numeric"
              required
            />
          </label>
          <div className="ops__photo">
            <ImageUpload
              kind="PROPERTY"
              label={L('صورة العربية (مطلوبة قبل نشر أي رحلة)', 'Photo of the car (needed before any ride goes live)')}
              value={draft.photoUrl}
              onChange={(url) => setDraft({ ...draft, photoUrl: url })}
              onError={setError}
            />
          </div>
          <p className="ops__formfoot">
            {L(
              'لو غيرت رقم اللوحة أو الماركة أو الموديل أو الكراسي، العربية هترجع للمراجعة تاني.',
              'Changing the plate, make, model or seats sends this car back for review.',
            )}
          </p>
          <div className="ops__formfoot">
            <button type="submit" className="ops__act ops__act--solid" disabled={busy}>
              {busy ? L('بنحفظ', 'Saving') : L('حفظ', 'Save')}
            </button>
            <button type="button" className="ops__act" onClick={() => setDraft(null)} disabled={busy}>
              {L('إلغاء', 'Cancel')}
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="ops__act" onClick={() => { setDraft({ ...EMPTY }); setNotice(null); setError(null); }}>
          {L('ضيف عربية تانية', 'Add another car')}
        </button>
      )}
    </div>
  );
}
