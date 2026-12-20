import { useEffect, useState, type FormEvent } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { api, ApiRequestError, type PropertyDashboard } from '../../lib/api';
import { placeLabel } from '../../lib/places';
import { formatMoney, moneyParts } from '../../lib/format';
import { OpsShell, OpsSection, OpsEmpty } from '../../components/layout/OpsShell';
import { Button, Input, Select, Textarea } from '../../components/ui/primitives';
import { ImageUpload } from '../../components/ui/ImageUpload';
import { StudySpotsPanel } from './StudySpotsPanel';
import { HOUSING, PROPERTY, VERIFICATION, dayLine, today, waited, word } from '../../lib/opsText';

export function PropertyDashboardPage() {
  const { locale } = useLocale();
  const { state: authState } = useAuth();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [state, setState] = useState<{
    status: 'loading' | 'ready' | 'error';
    data?: PropertyDashboard;
    message?: string;
  }>({ status: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .propertyDashboard()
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

  async function decide(id: string, decision: 'ACCEPT' | 'DECLINE') {
    setBusy(id);
    setNotice(null);
    try {
      await api.decideHousingRequest(id, decision);
      const fresh = await api.propertyDashboard();
      setState({ status: 'ready', data: fresh });
      setNotice(
        decision === 'ACCEPT'
          ? L('قبلت الطلب، والطالب هيوصله الرد.', 'Request accepted. The student has the answer.')
          : L('رفضت الطلب.', 'Request declined.'),
      );
    } catch (error) {
      setNotice(error instanceof ApiRequestError ? error.message : L('مقدرتش أنفذ الطلب', 'That did not go through'));
    } finally {
      setBusy(null);
    }
  }

  async function setVisibility(id: string, visible: boolean) {
    setBusy(`vis-${id}`);
    setNotice(null);
    try {
      await api.setPropertyVisibility(id, visible);
      const fresh = await api.propertyDashboard();
      setState({ status: 'ready', data: fresh });
      setNotice(
        visible
          ? L('الوحدة رجعت للكتالوج.', 'The unit is back on the catalogue.')
          : L('الوحدة اتشالت من الكتالوج، والطلبات القديمة زي ما هي.', 'The unit left the catalogue. Its requests are untouched.'),
      );
    } catch (error) {
      setNotice(error instanceof ApiRequestError ? error.message : L('مقدرتش أنفذ الطلب', 'That did not go through'));
    } finally {
      setBusy(null);
    }
  }

  const data = state.data;
  const account = authState.status === 'signedIn' ? authState.me.user : null;
  const fullName = data?.owner.fullName ?? account?.fullName ?? '';
  const initials = fullName.trim().charAt(0) || 'س';
  const request = data?.requests[0] ?? null;
  const verification = data?.owner.verificationStatus ?? 'NOT_SUBMITTED';

  return (
    <OpsShell
      eyebrow={L('صاحب سكن · طنطا', 'Property owner · Tanta')}
      title={fullName}
      initials={initials}
      meta={
        data ? (
          <>
            <span>{today(locale)}</span>
            <span>
              <b>{data.counts.published}</b> {L('وحدة منشورة', 'published')}
              {data.properties[0] ? ` · ${placeLabel(data.properties[0].area, locale)}${locale === 'ar' ? '، ' : ', '}${placeLabel(data.properties[0].city, locale)}` : ''}
            </span>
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
      {notice && <p className="ops__state-line">{notice}</p>}

      {data && (
        <div className="ops__two">
          <div className="ops__side">
            {request ? (
              <section className="ops__anchor" aria-label={L('طلب سكن مستني ردك', 'A housing request waiting on you')}>
                <p className="ops__alabel">{L('طلب سكن مستني ردك', 'Waiting on your answer')}</p>
                <h2 className="ops__atitle">
                  {request.student} · {request.property}
                </h2>
                <div className="ops__atime">
                  <b>{moneyParts(request.monthlyRent, locale).amount}</b>
                  <span>
                    {moneyParts(request.monthlyRent, locale).unit} {L('في الشهر', 'a month')}
                  </span>
                </div>
                <p className="ops__aline">
                  {request.message
                    ? request.message
                    : L(
                        `${placeLabel(request.area, locale)}${locale === 'ar' ? '، ' : ', '}${placeLabel(request.city, locale)}. الطلب وصلك ${waited(request.createdAt, locale)}.`,
                        `${request.area}, ${request.city}. The request has been ${waited(request.createdAt, locale)}.`,
                      )}
                </p>
                <div className="ops__arow">
                  <button
                    type="button"
                    className="ops__act ops__act--solid"
                    disabled={busy === request.id}
                    onClick={() => void decide(request.id, 'ACCEPT')}
                  >
                    {L('اقبل الطلب', 'Accept')}
                  </button>
                  <button
                    type="button"
                    className="ops__act"
                    disabled={busy === request.id}
                    onClick={() => void decide(request.id, 'DECLINE')}
                  >
                    {L('ارفض', 'Decline')}
                  </button>
                </div>
              </section>
            ) : (
              <OpsEmpty
                title={L('مفيش طلبات سكن مستنية', 'No housing requests waiting')}
                note={L(
                  'لما طالب يبعت طلب على وحدة منشورة، هيظهر هنا بالرسالة والإيجار.',
                  'When a student asks about a published unit, the request lands here with its message and rent.',
                )}
              />
            )}

            <div className="ops__figures">
              <div className="ops__fig">
                <p className="ops__figvalue">
                  {data.counts.waiting}
                  <small>{L('طلب', 'req.')}</small>
                </p>
                <p className="ops__figlabel">{L('مستني ردك', 'waiting on you')}</p>
              </div>
              <div className="ops__fig">
                <p className="ops__figvalue">
                  {data.counts.published}
                  <small>{L('وحدة', 'units')}</small>
                </p>
                <p className="ops__figlabel">{L('منشورة للطلبة', 'published to students')}</p>
              </div>
              <div className="ops__fig ops__fig--accent">
                <p className="ops__figvalue">
                  {moneyParts(data.counts.monthlyValue, locale).amount}
                  <small>{moneyParts(data.counts.monthlyValue, locale).unit}</small>
                </p>
                <p className="ops__figlabel">{L('إيجار شهري على الوحدات المنشورة', 'monthly rent published')}</p>
              </div>
            </div>
          </div>

          <div className="ops__main">
            <OpsSection
        title={L('أماكن المذاكرة', 'Study places')}
        note={L('المكان اللي بتملكه، بسعره ومميزاته. النشر قرار الإدارة.', 'The place you own, with its price and features. Publishing is the admin’s call.')}
      >
        <StudySpotsPanel />
      </OpsSection>

      <OpsSection
              title={L('طلبات السكن', 'Housing requests')}
              note={L('الأحدث الأول', 'newest first')}
            >
              {data.requests.length === 0 ? (
                <OpsEmpty title={L('مفيش طلبات', 'No requests')} />
              ) : (
                <div className="ops__list">
                  {data.requests.map((row) => (
                    <article className="ops__row" key={row.id}>
                      <p className="ops__rowwhen">{dayLine(row.createdAt, locale)}</p>
                      <div>
                        <p className="ops__rowtitle">
                          {row.student} · {row.property}
                        </p>
                        <p className="ops__rowmeta">
                          {placeLabel(row.area, locale)}، {placeLabel(row.city, locale)} · {formatMoney(row.monthlyRent, locale)}
                          {row.moveIn
                            ? ` · ${L('السكن من', 'move in')} ${dayLine(row.moveIn, locale)}`
                            : ''}
                        </p>
                      </div>
                      <div className="ops__rowend">
                        <span className="ops__pill ops__pill--warn">{word(HOUSING, row.status, locale)}</span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </OpsSection>

            <OpsSection
              title={L('وحداتك', 'Your units')}
              note={data.properties.length ? L(`${data.properties.length} وحدة`, `${data.properties.length} units`) : undefined}
            >
              {data.properties.length === 0 ? (
                <OpsEmpty
                  title={L('مفيش وحدات لسه', 'No units yet')}
                  note={L('ضيف وحدة، وبعد الموافقة عليها تظهر للطلبة.', 'Add a unit and it goes live to students once approved.')}
                />
              ) : (
                <div className="ops__list">
                  {data.properties.map((property) => (
                    <div key={property.id}>
                      <article className="ops__row">
                        <p className="ops__rowwhen">
                          {placeLabel(property.area, locale)}، {placeLabel(property.city, locale)}
                        </p>
                        <div>
                          <p className="ops__rowtitle">{property.title}</p>
                          <p className="ops__rowmeta">
                            {formatMoney(property.monthlyRent, locale)}
                            {' · '}
                            {L(
                              `${property.requests} طلب`,
                              `${property.requests} request${property.requests === 1 ? '' : 's'}`,
                            )}
                            {' · '}
                            {L('اتضافت', 'added')} {dayLine(property.createdAt, locale)}
                          </p>
                          <div className="cluster unit__acts">
                            <Button variant="secondary" onClick={() => setEditing(editing === property.id ? null : property.id)}>
                              {editing === property.id ? L('اقفل التعديل', 'Close the editor') : L('عدّل الوحدة', 'Edit this unit')}
                            </Button>
                            {property.published ? (
                              <Button
                                variant="ghost"
                                loading={busy === `vis-${property.id}`}
                                onClick={() => void setVisibility(property.id, property.status !== 'AVAILABLE')}
                              >
                                {property.status === 'AVAILABLE'
                                  ? L('اخفيها من الكتالوج', 'Hide from students')
                                  : L('رجّعها للكتالوج', 'Show it again')}
                              </Button>
                            ) : (
                              <span className="ops__rowmeta">{L('لسه محتاجة موافقة قبل ما تنشر', 'Still waiting for review')}</span>
                            )}
                          </div>
                        </div>
                        <div className="ops__rowend">
                          <span className="ops__pill ops__pill--quiet">{word(PROPERTY, property.status, locale)}</span>
                        </div>
                      </article>
                      {editing === property.id && (
                        <UnitEditor
                          property={property}
                          locale={locale}
                          onSaved={async (message) => {
                            setEditing(null);
                            const fresh = await api.propertyDashboard();
                            setState({ status: 'ready', data: fresh });
                            setNotice(message);
                          }}
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </OpsSection>
          </div>
        </div>
      )}
    </OpsShell>
  );
}

type Unit = NonNullable<PropertyDashboard['properties']>[number];

/** One unit's editor: the words on the listing, the rent, and its photos. */
function UnitEditor({
  property,
  locale,
  onSaved,
}: {
  property: Unit;
  locale: string;
  onSaved: (message: string) => Promise<void>;
}) {
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [images, setImages] = useState<string[]>(property.images.map((image) => image.url));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api.editProperty(property.id, {
        title: String(form.get('title') ?? ''),
        description: String(form.get('description') ?? ''),
        addressLine: String(form.get('addressLine') ?? ''),
        area: String(form.get('area') ?? ''),
        monthlyRent: String(form.get('monthlyRent') ?? ''),
        rooms: Number(form.get('rooms') ?? 1),
        bathrooms: Number(form.get('bathrooms') ?? 1),
        furnishing: String(form.get('furnishing') ?? 'FURNISHED'),
        amenities: String(form.get('amenities') ?? '')
          .split(/[,،]/)
          .map((item) => item.trim())
          .filter(Boolean),
        nearUniversity: form.get('nearUniversity') === 'on',
      });
      await api.setPropertyImages(
        property.id,
        images.filter((url) => url.trim().length > 0).map((url) => ({ url: url.trim() })),
      );
      await onSaved(L('الوحدة اتحدّثت.', 'The unit was updated.'));
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('مقدرتش أحفظ', 'That did not save'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="sahl-card unit__editor" onSubmit={save}>
      <Input name="title" label={L('عنوان الوحدة', 'Unit title')} defaultValue={property.title} required minLength={6} maxLength={120} />
      <Input name="monthlyRent" label={L('الإيجار الشهري بالجنيه', 'Monthly rent in pounds')} defaultValue={property.monthlyRent ?? ''} required inputMode="decimal" dir="ltr" />
      <div className="unit__pair">
        <Input name="rooms" label={L('أوض', 'Rooms')} type="number" min={1} max={20} defaultValue={String(property.rooms)} required />
        <Input name="bathrooms" label={L('حمامات', 'Bathrooms')} type="number" min={1} max={10} defaultValue={String(property.bathrooms)} required />
      </div>
      <Select name="furnishing" label={L('الفرش', 'Furnishing')} defaultValue={property.furnishing}>
        <option value="FURNISHED">{L('مفروشة', 'Furnished')}</option>
        <option value="SEMI_FURNISHED">{L('نصف مفروشة', 'Semi furnished')}</option>
        <option value="UNFURNISHED">{L('من غير فرش', 'Unfurnished')}</option>
      </Select>
      <Input name="area" label={L('المنطقة', 'Area')} defaultValue={property.area} required minLength={2} maxLength={80} />
      <Input name="addressLine" label={L('العنوان', 'Address')} defaultValue={property.addressLine} required minLength={4} maxLength={200} />
      <Textarea name="description" label={L('الوصف', 'Description')} defaultValue={property.description} required minLength={20} maxLength={4000} />
      <Input name="amenities" label={L('المميزات، بينهم فاصلة', 'Features, separated by commas')} defaultValue={property.amenities.join('، ')} />
      <label className="unit__check">
        <input type="checkbox" name="nearUniversity" defaultChecked={property.nearUniversity} />
        <span>{L('قريبة من الجامعة', 'Near the university')}</span>
      </label>
      <fieldset className="unit__images">
        <legend>{L('صور الوحدة', 'Unit photos')}</legend>
        {images.map((url, index) => (
          <div className="unit__imageline" key={index}>
            <ImageUpload
              kind="PROPERTY"
              label={L(`صورة ${index + 1}`, `Photo ${index + 1}`)}
              value={url}
              compact
              onChange={(next) => setImages(images.map((item, at) => (at === index ? next : item)))}
              onError={setError}
            />
            <Button variant="ghost" type="button" onClick={() => setImages(images.filter((_, at) => at !== index))}>
              {L('شيل', 'Remove')}
            </Button>
          </div>
        ))}
        {images.length < 8 && (
          <Button variant="ghost" type="button" onClick={() => setImages([...images, ''])}>
            {L('ضيف صورة', 'Add a photo')}
          </Button>
        )}
      </fieldset>
      <div className="cluster">
        <Button type="submit" loading={busy}>{L('احفظ التعديل', 'Save changes')}</Button>
      </div>
      {error && <p className="ops__error">{error}</p>}
    </form>
  );
}
