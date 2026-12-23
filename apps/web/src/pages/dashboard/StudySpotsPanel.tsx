import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError, type StudySpotInput, type StudySpotRow } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import { ImageUpload } from '../../components/ui/ImageUpload';
import { Button } from '../../components/ui/primitives';

/**
 * The study places a provider runs. The list is theirs alone (the server filters
 * by owner), a new place is saved as a draft, and publishing stays the admin's
 * decision — so this screen says "saved", never "live".
 */
const CATEGORIES = [
  ['LIBRARY', 'مكتبة', 'Library'],
  ['QUIET_CAFE', 'كافيه هادي', 'Quiet cafe'],
  ['COWORKING', 'مساحة عمل', 'Coworking'],
  ['STUDY_SPACE', 'قاعة مذاكرة', 'Study space'],
] as const;

const FEATURES = [
  ['wifi', 'واي فاي', 'Wi-Fi'],
  ['power', 'فيش كهربا', 'Power sockets'],
  ['quiet', 'هادية', 'Quiet'],
  ['group_rooms', 'أوض مذاكرة جماعية', 'Group rooms'],
  ['printing', 'طباعة', 'Printing'],
  ['air_conditioning', 'تكييف', 'Air conditioning'],
  ['coffee', 'قهوة', 'Coffee'],
  ['water', 'مياه', 'Water'],
  ['lockers', 'خزانات', 'Lockers'],
] as const;

type Draft = {
  id: string | null;
  name: string;
  nameEn: string;
  category: string;
  area: string;
  addressLine: string;
  priceFrom: string;
  priceNote: string;
  amenities: string[];
  images: string[];
};

const EMPTY: Draft = {
  id: null,
  name: '',
  nameEn: '',
  category: 'STUDY_SPACE',
  area: '',
  addressLine: '',
  priceFrom: '',
  priceNote: '',
  amenities: [],
  images: [],
};

const draftOf = (spot: StudySpotRow): Draft => ({
  id: spot.id,
  name: spot.name,
  nameEn: spot.nameEn ?? '',
  category: spot.category,
  area: spot.area,
  addressLine: spot.addressLine,
  priceFrom: spot.priceFrom ?? '',
  priceNote: spot.priceNote ?? '',
  amenities: spot.amenities ?? [],
  images: spot.images ?? [],
});

export function StudySpotsPanel() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [spots, setSpots] = useState<StudySpotRow[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .studySpots()
      .then((result) => !cancelled && setSpots(result.spots))
      .catch(() => !cancelled && setSpots([]));
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleFeature = (code: string) => {
    if (!draft) return;
    setDraft({
      ...draft,
      amenities: draft.amenities.includes(code)
        ? draft.amenities.filter((item) => item !== code)
        : [...draft.amenities, code],
    });
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const body: StudySpotInput = {
      name: draft.name.trim(),
      nameEn: draft.nameEn.trim() || null,
      category: draft.category,
      area: draft.area.trim(),
      addressLine: draft.addressLine.trim(),
      priceFrom: draft.priceFrom.trim() || null,
      priceNote: draft.priceNote.trim() || null,
      amenities: draft.amenities,
      images: draft.images,
    };
    try {
      if (draft.id) {
        const result = await api.updateStudySpot(draft.id, body);
        setSpots((rows) => (rows ?? []).map((row) => (row.id === result.spot.id ? result.spot : row)));
        setNotice(L('اتحفظ. تنشره إنت لما يكون جاهز.', 'Saved. You publish it when it is ready.'));
      } else {
        const result = await api.addStudySpot(body);
        const row: StudySpotRow = {
          id: result.spot.id,
          name: body.name,
          nameEn: body.nameEn ?? null,
          category: body.category,
          area: body.area,
          addressLine: body.addressLine,
          priceFrom: body.priceFrom ?? null,
          priceNote: body.priceNote ?? null,
          amenities: body.amenities ?? [],
          images: body.images ?? [],
          status: result.spot.status,
        };
        setSpots((rows) => [row, ...(rows ?? [])]);
        setNotice(L('المكان اتضاف كمسودة. ضيف صورة وانشره عشان الطلبة يشوفوه.', 'The place is saved as a draft. Add a photo and publish it so students can see it.'));
      }
      setDraft(null);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('مش قادرين نحفظ.', 'Could not save.'));
    } finally {
      setBusy(false);
    }
  };

  async function publish(spot: StudySpotRow) {
    setPublishing(spot.id);
    setNotice(null);
    setError(null);
    try {
      await api.publishStudySpot(spot.id);
      setSpots((rows) => (rows ?? []).map((row) => (row.id === spot.id ? { ...row, status: 'PUBLISHED' } : row)));
      setNotice(L('المكان اتنشر وظهر للطلبة.', 'The place is published and students can see it.'));
    } catch (caught) {
      setError(
        caught instanceof ApiRequestError && caught.code === 'PHOTO_REQUIRED'
          ? L('ضيف صورة للمكان الأول، وبعدها انشر.', 'Add a photo of the place first, then publish.')
          : caught instanceof ApiRequestError
            ? caught.message
            : L('النشر ما تمّش.', 'Publishing did not go through.'),
      );
    } finally {
      setPublishing(null);
    }
  }

  return (
    <div>
      {spots === null && <p className="ops__state-line">{L('بنجيب أماكنك', 'Reading your places')}</p>}
      {spots && spots.length === 0 && !draft && (
        <p className="ops__state-line">{L('مفيش مكان مذاكرة على حسابك لسه.', 'No study place on your account yet.')}</p>
      )}

      {spots && spots.length > 0 && (
        <ul className="ops__list">
          {spots.map((spot) => (
            <li className="ops__row" key={spot.id}>
              <span className="ops__rowwhen">{spot.priceFrom ? formatMoney(spot.priceFrom, locale) : '—'}</span>
              <div>
                <div className="ops__rowtitle">{locale === 'en' && spot.nameEn ? spot.nameEn : spot.name}</div>
                <div className="ops__rowmeta">
                  {spot.area} ·{' '}
                  {spot.status === 'PUBLISHED' ? L('منشور', 'Published') : spot.status === 'SUSPENDED' ? L('موقوف', 'Stopped') : L('مسودة', 'Draft')}
                </div>
              </div>
              <div className="ops__rowend">
                {spot.status !== 'PUBLISHED' && (
                  <button
                    type="button"
                    className="ops__act ops__act--solid"
                    disabled={publishing === spot.id}
                    onClick={() => void publish(spot)}
                  >
                    {publishing === spot.id ? L('بنشر…', 'Publishing…') : L('انشر المكان', 'Publish it')}
                  </button>
                )}
                <button
                  type="button"
                  className="ops__act"
                  onClick={() => {
                    setDraft(draftOf(spot));
                    setNotice(null);
                    setError(null);
                  }}
                >
                  {L('تعديل', 'Edit')}
                </button>
              </div>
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
            {L('اسم المكان', 'Place name')}
            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required minLength={2} maxLength={120} />
          </label>
          <label>
            {L('الاسم بالإنجليزي', 'Name in English')}
            <input value={draft.nameEn} onChange={(e) => setDraft({ ...draft, nameEn: e.target.value })} maxLength={120} placeholder={L('اختياري', 'Optional')} />
          </label>
          <label>
            {L('النوع', 'Type')}
            <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
              {CATEGORIES.map(([code, ar, en]) => (
                <option key={code} value={code}>
                  {locale === 'ar' ? ar : en}
                </option>
              ))}
            </select>
          </label>
          <label>
            {L('المنطقة', 'Area')}
            <input value={draft.area} onChange={(e) => setDraft({ ...draft, area: e.target.value })} required minLength={2} maxLength={80} />
          </label>
          <label>
            {L('العنوان', 'Address')}
            <input value={draft.addressLine} onChange={(e) => setDraft({ ...draft, addressLine: e.target.value })} required minLength={4} maxLength={200} />
          </label>
          <label>
            {L('السعر من (جنيه)', 'Price from (EGP)')}
            <input value={draft.priceFrom} onChange={(e) => setDraft({ ...draft, priceFrom: e.target.value })} inputMode="decimal" placeholder={L('اختياري', 'Optional')} />
          </label>
          <label>
            {L('ملاحظة السعر', 'Price note')}
            <input value={draft.priceNote} onChange={(e) => setDraft({ ...draft, priceNote: e.target.value })} maxLength={120} placeholder={L('مثال: الساعة', 'e.g. per hour')} />
          </label>
          <fieldset className="ops__form-wide">
            <legend>{L('المميزات', 'Features')}</legend>
            <div className="cluster">
              {FEATURES.map(([code, ar, en]) => (
                <label key={code} className="ops__check">
                  <input type="checkbox" checked={draft.amenities.includes(code)} onChange={() => toggleFeature(code)} />
                  <span>{locale === 'ar' ? ar : en}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="ops__form-wide">
            <ImageUpload
              kind="PROPERTY"
              label={L('صورة المكان', 'A picture of the place')}
              value={draft.images[0] ?? ''}
              onChange={(url) => setDraft({ ...draft, images: url ? [url, ...draft.images.slice(1)] : draft.images.slice(1) })}
              onError={(message) => setError(message)}
            />
          </div>
          <div className="ops__formfoot">
            <Button type="submit" loading={busy}>{L('حفظ', 'Save')}</Button>
            <Button variant="secondary" onClick={() => setDraft(null)} disabled={busy}>{L('إلغاء', 'Cancel')}</Button>
          </div>
        </form>
      ) : (
        <Button variant="secondary" onClick={() => { setDraft({ ...EMPTY }); setNotice(null); setError(null); }}>
          {L('ضيف مكان مذاكرة', 'Add a study place')}
        </Button>
      )}
    </div>
  );
}
