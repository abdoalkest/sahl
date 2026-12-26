import { RoleReportsCard } from '../../components/dashboard/RoleReportsCard';
import { ProviderComplaintsCard } from '../../components/dashboard/ProviderComplaintsCard';
import { useEffect, useState, type FormEvent } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { api, ApiRequestError, type PropertyDashboard } from '../../lib/api';
import { placeLabel, placeText } from '../../lib/places';
import { formatMoney, moneyParts } from '../../lib/format';
import { ViewingSlotsPanel } from '../../components/dashboard/ViewingSlotsPanel';
import { OpsShell, OpsSection, OpsEmpty } from '../../components/layout/OpsShell';
import { LazyMount } from '../../components/layout/LazyMount';
import { VerificationPanel } from '../../components/provider/VerificationPanel';
import { Button, Input, Select, Textarea } from '../../components/ui/primitives';
import { ImageUpload } from '../../components/ui/ImageUpload';
import { HOUSING, PROPERTY, VERIFICATION, dayLine, today, waited, word } from '../../lib/opsText';
import { countLabel } from '../../lib/plural';

export function PropertyDashboardPage() {
  const [contact, setContact] = useState<{ whatsapp: string | null; visible: boolean } | null>(null);
  const [contactNote, setContactNote] = useState<string | null>(null);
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
    api.ownerContact().then((answer) => !cancelled && setContact(answer.contact)).catch(() => undefined);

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

  const [adding, setAdding] = useState(false);
  const [addBusy, setAddBusy] = useState(false);
  const [addNote, setAddNote] = useState<string | null>(null);
  /* The photos of the unit being added, before it exists. */
  const [addImages, setAddImages] = useState<string[]>([]);

  /* The empty state told a landlord to add a unit and there was no button to do
     it: the API could create one all along, the screen never asked. */
  async function addUnit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    /* The browser's own "Please fill out this field." is English on an Arabic
       page, and it is easy to miss: the form says what is missing in Arabic. */
    const required: Array<[string, string]> = [
      ['title', 'عنوان الوحدة'],
      ['description', 'وصف الوحدة'],
      ['addressLine', 'العنوان'],
      ['area', 'المنطقة'],
      ['monthlyRent', 'الإيجار الشهري'],
    ];
    const missing = required.filter(([name]) => String(form.get(name) ?? '').trim().length === 0).map(([, label]) => label);
    if (missing.length > 0) {
      setAddNote(L(`ناقص: ${missing.join('، ')}. اكتبهم وبعدها احفظ.`, `Missing: ${missing.join(', ')}. Fill them in and save.`));
      return;
    }
    setAddBusy(true);
    setAddNote(null);
    try {
      await api.addProperty({
        title: String(form.get('title') ?? ''),
        description: String(form.get('description') ?? ''),
        propertyType: String(form.get('propertyType') ?? 'FULL_APARTMENT') as 'FULL_APARTMENT',
        addressLine: String(form.get('addressLine') ?? ''),
        area: String(form.get('area') ?? ''),
        monthlyRent: String(form.get('monthlyRent') ?? ''),
        rooms: Number(form.get('rooms') ?? 1),
        furnishing: String(form.get('furnishing') ?? 'FURNISHED') as 'FURNISHED',
        images: addImages.filter((url) => url.trim().length > 0),
      });
      const fresh = await api.propertyDashboard();
      setState({ status: 'ready', data: fresh });
      setAdding(false);
      setAddImages([]);
      setAddNote(L('الوحدة اتضافت ومستنية موافقة الإدارة قبل ما تظهر للطلبة.', 'The unit is added and waits for the desk before students see it.'));
    } catch (caught) {
      const code = caught instanceof ApiRequestError ? caught.code : null;
      setAddNote(
        code === 'VERIFICATION_REQUIRED'
            ? L('لازم توثيقك يتقبل الأول. ابعت مستنداتك من صفحة التوثيق.', 'Your verification has to be accepted first. Send your documents from the verification page.')
            : code === 'PROFILE_PHOTO_MISSING'
              ? L('ارفع صورتك من صفحة حسابك الأول.', 'Add your photo on the account page first.')
              : caught instanceof ApiRequestError
                ? caught.message
                : L('الوحدة ما اتضافتش.', 'The unit was not added.'),
      );
    } finally {
      setAddBusy(false);
    }
  }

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

  /* A draft has to be sent to the desk before anyone can approve it; without
     this button a unit sat in DRAFT for ever. */
  async function sendForReview(id: string) {
    setNotice(null);
    setBusy(`send-${id}`);
    try {
      await api.publishProperty(id);
      const fresh = await api.propertyDashboard();
      setState({ status: 'ready', data: fresh });
      setNotice(L('الوحدة اتبعتت للمراجعة، وهنقولك أول ما تتقبل.', 'The unit is with the desk for review; we will tell you when it is accepted.'));
    } catch (caught) {
      /* The API answers in codes; this page answers in Arabic and says who is
         holding the unit. */
      const code = caught instanceof ApiRequestError ? caught.code : null;
      setNotice(
        code === 'PHOTO_REQUIRED'
            ? L('الوحدة محتاجة صورتين على الأقل قبل ما تتبعت للمراجعة. ضيف صور من كارت الوحدة.', 'A unit needs at least two photos before it goes to the desk. Add them from the unit card.')
            : code === 'PROFILE_PHOTO_MISSING'
              ? L('ارفع صورتك من صفحة حسابك الأول، وبعدها ابعت الوحدة للمراجعة.', 'Add your photo on the account page first, then send the unit for review.')
            : code === 'VERIFICATION_REQUIRED'
              ? L('توثيقك لسه ما اتعمدش. ابعت مستنداتك من صفحة التوثيق.', 'Your verification is not approved yet. Send your documents from the verification page.')
              : caught instanceof ApiRequestError
                ? caught.message
                : L('مقدرتش أبعت الوحدة للمراجعة.', 'Could not send the unit for review.'),
      );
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
  const verification = data?.owner.verificationStatus ?? null;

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
              {data.properties[0] ? ` · ${placeLabel(data.properties[0].area, locale)}${placeLabel(data.properties[0].city, locale) && placeLabel(data.properties[0].city, locale) !== placeLabel(data.properties[0].area, locale) ? `${locale === 'ar' ? '، ' : ', '}${placeLabel(data.properties[0].city, locale)}` : ''}` : ''}
            </span>
          </>
        ) : (
          <span>{today(locale)}</span>
        )
      }
      status={
        verification
          ? {
              text: word(VERIFICATION, verification, locale),
              tone: verification === 'VERIFIED' ? 'ok' : verification === 'NOT_SUBMITTED' ? 'warn' : 'quiet',
              to: verification === 'VERIFIED' ? undefined : '/dashboard/verification',
            }
          : undefined
      }
    >
      {state.status === 'loading' && !data && <p className="ops__state-line">{L('بنحدّث أرقامك…', 'Updating your numbers…')}</p>}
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
                        `${placeText(request.area, request.city, locale)}. الطلب وصلك ${waited(request.createdAt, locale)}.`,
                        `${placeText(request.area, request.city, locale)}. The request has been ${waited(request.createdAt, locale)}.`,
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
            {/* A landlord owns flats, not study places: the panel left this desk
                (owner, 22 Dec 2026). */}

      <LazyMount><VerificationPanel role="PROPERTY_OWNER" /></LazyMount>

      {/* The number the WhatsApp button on every listing dials. Without it the
          page says "the owner has not published a number", which is the wrong
          thing for a student to read (owner, 25 Dec 2026). */}
      <OpsSection
        title={L('رقم الواتساب اللي يظهر للطلبة', 'The WhatsApp number students see')}
        note={L(
          'الرقم ده هو اللي بيظهر على كل وحداتك، والطالب بيكلمك منه بضغطة. تقدر تقفله في أي وقت.',
          'This is the number on all your listings, and a student reaches you in one tap. You can hide it at any time.',
        )}
      >
        <form
          className="ops__form"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            setContactNote(null);
            try {
              const saved = await api.setOwnerContact({
                whatsapp: String(form.get('whatsapp') ?? '').trim() || null,
                visible: form.get('visible') === 'on',
              });
              setContact(saved.contact);
              setContactNote(L('اتحفظ. الرقم ده اللي هيظهر للطلبة.', 'Saved. This is the number students will see.'));
            } catch (error) {
              setContactNote(error instanceof ApiRequestError ? error.message : L('الرقم ما اتحفظش.', 'The number was not saved.'));
            }
          }}
        >
          <label>
            {L('الرقم (بكود الدولة)', 'The number (with country code)')}
            <input name="whatsapp" defaultValue={contact?.whatsapp ?? ''} dir="ltr" inputMode="tel" placeholder="+2010…" />
          </label>
          <label className="ops__check">
            <input type="checkbox" name="visible" defaultChecked={contact?.visible ?? false} />
            {L('اظهر الرقم على وحداتي', 'Show the number on my listings')}
          </label>
          <div className="ops__formfoot">
            <button className="ops__act ops__act--solid" type="submit">
              {L('احفظ', 'Save')}
            </button>
            {contact?.visible && <span className="ops__pill">{L('ظاهر للطلبة', 'Visible to students')}</span>}
          </div>
        </form>
        {contactNote && <p className="ops__note">{contactNote}</p>}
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
                          {placeText(row.area, row.city, locale)} · {formatMoney(row.monthlyRent, locale)}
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

            <OwnerThreads locale={locale === 'en' ? 'en' : 'ar'} />

            <OpsSection
              title={L('وحداتك', 'Your units')}
              note={data.properties.length ? `${data.properties.length} ${countLabel(data.properties.length, { ar: { one: 'وحدة', two: 'وحدتين', few: 'وحدات', many: 'وحدة' }, en: { one: 'unit', many: 'units' } }, locale)}` : undefined}
            >
              {addNote && <p className="ops__note">{addNote}</p>}
              {!adding && (
                <div className="ops__formfoot">
                  <button type="button" className="ops__act ops__act--solid" onClick={() => setAdding(true)}>
                    {L('ضيف وحدة', 'Add a unit')}
                  </button>
                </div>
              )}
              {adding && (
                <form className="sahl-card unit__editor" onSubmit={addUnit} noValidate>
                  <Input name="title" label={L('عنوان الوحدة', 'Unit title')} required minLength={6} maxLength={120} />
                  <Input name="monthlyRent" label={L('الإيجار الشهري بالجنيه', 'Monthly rent in pounds')} required inputMode="decimal" dir="ltr" />
                  <div className="unit__pair">
                    <Input name="rooms" label={L('أوض', 'Rooms')} type="number" min={1} max={20} defaultValue="2" required />
                    <Select name="propertyType" label={L('نوع الوحدة', 'Unit type')} defaultValue="FULL_APARTMENT">
                      <option value="FULL_APARTMENT">{L('شقة كاملة', 'Full apartment')}</option>
                      <option value="ROOM">{L('أوضة', 'Room')}</option>
                      <option value="SHARED_HOUSING">{L('سكن مشترك', 'Shared housing')}</option>
                    </Select>
                  </div>
                  <Select name="furnishing" label={L('الفرش', 'Furnishing')} defaultValue="FURNISHED">
                    <option value="FURNISHED">{L('مفروشة', 'Furnished')}</option>
                    <option value="SEMI_FURNISHED">{L('نصف مفروشة', 'Semi furnished')}</option>
                    <option value="UNFURNISHED">{L('من غير فرش', 'Unfurnished')}</option>
                  </Select>
                  <Input name="area" label={L('المنطقة', 'Area')} required minLength={2} maxLength={80} />
                  <Input name="addressLine" label={L('العنوان', 'Address')} required minLength={4} maxLength={200} />
                  <Textarea name="description" label={L('الوصف', 'Description')} required minLength={20} maxLength={4000} rows={4} />
                  <fieldset className="unit__images">
                    <legend>{L('صور الوحدة', 'Unit photos')}</legend>
                    {addImages.map((url, index) => (
                      <div className="unit__imageline" key={index}>
                        <ImageUpload
                          kind="PROPERTY"
                          label={L(`صورة ${index + 1}`, `Photo ${index + 1}`)}
                          value={url}
                          compact
                          onChange={(next) => setAddImages(addImages.map((item, at) => (at === index ? next : item)))}
                          onError={setAddNote}
                        />
                        <Button variant="ghost" type="button" onClick={() => setAddImages(addImages.filter((_, at) => at !== index))}>
                          {L('شيل', 'Remove')}
                        </Button>
                      </div>
                    ))}
                    {addImages.length < 8 && (
                      <Button variant="ghost" type="button" onClick={() => setAddImages([...addImages, ''])}>
                        {L('ضيف صورة', 'Add a photo')}
                      </Button>
                    )}
                    <p className="unit__hint">{L('وحدة من غير صورة مش بتظهر للطلبة.', 'A unit with no photo is not shown to students.')}</p>
                  </fieldset>
                  <div className="cluster">
                    <Button type="submit" loading={addBusy}>{L('احفظ الوحدة', 'Save the unit')}</Button>
                    <Button variant="ghost" type="button" onClick={() => setAdding(false)}>{L('إلغاء', 'Cancel')}</Button>
                  </div>
                </form>
              )}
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
                          {placeText(property.area, property.city, locale)}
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
                          {property.status !== 'DRAFT' && <ViewingSlotsPanel propertyId={property.id} />}
                          <div className="cluster unit__acts">
                            <Button
                              variant="secondary"
                              loading={busy === `send-${property.id}`}
                              /* A draft with no photo is not sent: the desk
                                 cannot review what the student cannot see, and
                                 the button says so instead of failing later. */
                              disabled={property.status === 'DRAFT' && property.images.length < 2}
                              onClick={() =>
                                property.status === 'DRAFT'
                                  ? void sendForReview(property.id)
                                  : setEditing(editing === property.id ? null : property.id)
                              }
                            >
                              {property.status === 'DRAFT'
                                ? L('ابعت للمراجعة', 'Send for review')
                                : editing === property.id
                                  ? L('اقفل التعديل', 'Close the editor')
                                  : L('عدّل الوحدة', 'Edit this unit')}
                            </Button>
                            {property.status === 'DRAFT' && property.images.length < 2 && (
                              <p className="ops__note unit__blocked">
                                {L('الوحدة محتاجة صورتين على الأقل قبل ما تتبعت للمراجعة — صورة واحدة مش كفاية.', 'A unit needs at least two photos before it goes to the desk; one is not enough.')}
                              </p>
                            )}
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
      <LazyMount><RoleReportsCard /></LazyMount>
      <LazyMount><ProviderComplaintsCard /></LazyMount>
    </OpsShell>
  );
}

type Unit = NonNullable<PropertyDashboard['properties']>[number];

/** One unit's editor: the words on the listing, the rent, and its photos. */
/* The student could write to the landlord and nobody could answer: the provider
   side of the conversation existed in the API and had no screen. */
function OwnerThreads({ locale }: { locale: 'ar' | 'en' }) {
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [threads, setThreads] = useState<Array<{ id: string; property: { id: string; title: string }; with: { name: string } }> | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [messages, setMessages] = useState<Array<{ id: string; mine: boolean; body: string; createdAt: string }>>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .ownerHousingThreads()
      .then((data) => setThreads(data.threads))
      .catch(() => setThreads([]));
  }, []);

  async function openThread(id: string) {
    setOpen(id);
    setMessages([]);
    try {
      const data = await api.ownerHousingThread(id);
      setMessages(data.messages);
    } catch {
      setMessages([]);
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!open || draft.trim().length === 0) return;
    setBusy(true);
    try {
      await api.ownerHousingThreadSend(open, draft.trim());
      setDraft('');
      const data = await api.ownerHousingThread(open);
      setMessages(data.messages);
    } finally {
      setBusy(false);
    }
  }

  return (
    <OpsSection
      title={L('محادثات مع الطلبة', 'Conversations with students')}
      note={L('اللي بيسأل على وحدة بيكلّمك من هنا.', 'Anyone asking about a unit talks to you here.')}
    >
      {threads === null && <p className="ops__state-line">{L('بنقرا المحادثات…', 'Reading the conversations…')}</p>}
      {threads !== null && threads.length === 0 && (
        <OpsEmpty title={L('مفيش محادثات لسه', 'No conversations yet')} note={L('لما طالب يكلّمك على وحدة، المحادثة تظهر هنا.', 'When a student writes about a unit, it lands here.')} />
      )}
      {threads !== null && threads.length > 0 && (
        <div className="ops__list">
          {threads.map((thread) => (
            <div key={thread.id}>
              <article className="ops__row">
                <div>
                  <p className="ops__rowtitle">{thread.with.name}</p>
                  <p className="ops__rowmeta">{thread.property.title}</p>
                </div>
                <button type="button" className="ops__act" onClick={() => void openThread(thread.id)}>
                  {open === thread.id ? L('مفتوحة', 'Open') : L('افتح المحادثة', 'Open')}
                </button>
              </article>
              {open === thread.id && (
                <div className="ops__answer">
                  {/* Same bubbles the student sees, mirrored: a conversation
                      read as labelled lines is not the same screen twice. */}
                  {messages.length === 0 ? (
                    <p className="ops__muted">{L('مفيش رسايل لسه.', 'No messages yet.')}</p>
                  ) : (
                    <ul className="housing-chat housing-chat--panel">
                      {messages.map((message) => (
                        <li key={message.id} className={message.mine ? 'housing-chat__mine' : 'housing-chat__theirs'}>
                          <p>{message.body}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  <form onSubmit={send} className="owner-reply" noValidate>
                    <label className="ops__field">
                      <span>{L('ردك', 'Your reply')}</span>
                      <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={1000} />
                    </label>
                    <button type="submit" className="ops__act ops__act--solid" disabled={busy || draft.trim().length === 0}>
                      {L('ابعت', 'Send')}
                    </button>
                  </form>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </OpsSection>
  );
}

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
    <form className="sahl-card unit__editor" onSubmit={save} noValidate>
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
