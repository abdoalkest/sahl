import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ROLE_HOME_PATH, type Role } from '@sahl/shared';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { api, ApiRequestError, type VerificationRequestView } from '../../lib/api';
import { DOCUMENT_NAMES, NEXT_STEP, STATUS, fileSize } from '../../lib/verificationCopy';
import { fieldErrors, formMessage } from '../../lib/fieldErrors';
import { PublicShell } from '../../components/layout/Shell';
import { Button, Input, Select, Textarea } from '../../components/ui/primitives';
import { ArrowForwardIcon, CheckIcon } from '../../components/icons';
import { statusText } from '../../lib/statusText';

/**
 * /join: the way in for somebody who wants to work on SAHL.
 *
 * One journey, six steps, no detours: pick what you are, make the account if you
 * have none, add what the platform needs to know, attach the papers, send it for
 * review, and then watch the answer. Everything here already existed as routes —
 * registration, the verification request, the documents, the submit — and this
 * page is the road between them, so nobody has to find four screens on their own.
 */

type Kind = 'HOUSING' | 'FOOD' | 'RIDE';

const KINDS: Array<{
  key: Kind;
  role: Role;
  title: [string, string];
  pitch: [string, string];
  after: [string, string];
  needs: [string, string];
}> = [
  {
    key: 'HOUSING',
    role: 'PROPERTY_OWNER',
    title: ['سكن', 'Housing'],
    pitch: ['عندك شقة أو غرفة أو أوضة لطلبة طنطا؟', 'A flat, a room or a bed for Tanta students?'],
    after: ['تنشر وحداتك، وتستقبل طلبات الطلبة وترد عليها، وتدير المحادثات من لوحتك.', 'List your units, take student requests, answer them and run the conversations from your dashboard.'],
    needs: ['بطاقة الرقم القومي، وورقة تثبت ملكية الوحدة أو حقك في تأجيرها.', 'Your national ID, and a paper proving you own the unit or may rent it out.'],
  },
  {
    key: 'FOOD',
    role: 'RESTAURANT_OWNER',
    title: ['مطعم أو كافيه', 'Restaurant or café'],
    pitch: ['بتطبخ أو بتقدّم أكل قريب من الجامعة؟', 'Cooking or serving food near campus?'],
    after: ['تنشر عروض وأكل بأسعار وأوقات تحددها، وتستقبل أوردرات وتتابعها من لوحتك.', 'Publish offers and food at your own prices and times, and take and track orders from your dashboard.'],
    needs: ['السجل التجاري أو البطاقة الضريبية، وصورة شخصية، ورقم تواصل للنشاط.', 'Your commercial register or tax card, a photo of yourself, and a contact number for the business.'],
  },
  {
    key: 'RIDE',
    role: 'DRIVER',
    title: ['سواق', 'Driver'],
    pitch: ['عندك عربية وماشي على خط الجامعة؟', 'Have a car and drive the campus line?'],
    after: ['تنشر رحلات بعدد كراسي وسعر ووقت، والطلبة تحجز الكرسي من المنصة.', 'Publish rides with seats, a price and a time, and students book a seat on the platform.'],
    needs: ['رخصة القيادة، ورخصة السيارة، وتأمينها، وصورة شخصية، وبيانات العربية.', 'Your driving licence, the vehicle registration, its insurance, a photo of yourself and the car details.'],
  },
];

const ROLE_OF: Record<Kind, Role> = { HOUSING: 'PROPERTY_OWNER', FOOD: 'RESTAURANT_OWNER', RIDE: 'DRIVER' };

type Step = 'kind' | 'account' | 'details' | 'documents' | 'review' | 'status';

export function JoinPage() {
  const { locale } = useLocale();
  const { state: authState, register, signOut, refresh } = useAuth();
  const navigate = useNavigate();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const user = authState.status === 'signedIn' ? authState.me.user : null;

  const [kind, setKind] = useState<Kind | null>(null);
  const [step, setStep] = useState<Step>('kind');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [request, setRequest] = useState<VerificationRequestView | null>(null);
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  const chosen = useMemo(() => KINDS.find((entry) => entry.key === kind) ?? null, [kind]);
  const wantedRole = kind ? ROLE_OF[kind] : null;

  /* Coming back to the page with an account already in the right role: pick the
     journey up where it actually stands instead of starting again. */
  const loadRequest = useCallback(async () => {
    try {
      const answer = await api.verificationMine();
      setRequest(answer.request);
      return answer.request;
    } catch {
      return null;
    }
  }, []);

  /* A provider coming back to /join already knows what they are: the account's
     role says it, so the journey opens on their own step instead of the menu. */
  useEffect(() => {
    if (!user || kind) return;
    const match = (Object.entries(ROLE_OF) as Array<[Kind, Role]>).find(([, role]) => role === user.role);
    if (match) setKind(match[0]);
  }, [user, kind]);

  useEffect(() => {
    if (!user || !wantedRole || user.role !== wantedRole) return;
    let alive = true;
    void (async () => {
      const current = await loadRequest();
      if (!alive) return;
      if (current) {
        setRequest(current);
        setStep(['PENDING_REVIEW', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED'].includes(current.status) ? 'status' : 'documents');
      } else {
        setStep('details');
      }
    })();
    return () => {
      alive = false;
    };
  }, [user, wantedRole, loadRequest]);

  function pick(next: Kind) {
    setKind(next);
    setError(null);
    setStep('account');
  }

  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!kind) return;
    const data = new FormData(event.currentTarget);
    const body: Record<string, unknown> = { role: ROLE_OF[kind], locale: locale === 'ar' ? 'AR' : 'EN' };
    for (const [key, value] of data.entries()) {
      if (typeof value === 'string' && value.trim() !== '') body[key] = value.trim();
    }
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await register(body);
      setStep('details');
    } catch (caught) {
      /* The refusal names the field that is wrong; say so under that field. */
      const named = fieldErrors(caught);
      setFields(named);
      setError(formMessage(caught, L('التسجيل ما تمّش.', 'The account was not created.')));
    } finally {
      setBusy(false);
    }
  }

  async function addVehicle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await api.addVehicle({
        make: String(data.get('make') ?? '').trim(),
        model: String(data.get('model') ?? '').trim(),
        year: Number(data.get('year')) || null,
        plateNumber: String(data.get('plateNumber') ?? '').trim(),
        color: String(data.get('color') ?? '').trim() || null,
        seats: Number(data.get('seats')) || 4,
      });
      setStep('documents');
    } catch (caught) {
      setFields(fieldErrors(caught));
      setError(formMessage(caught, L('بيانات العربية ما اتسجلتش.', 'The car details were not saved.')));
    } finally {
      setBusy(false);
    }
  }

  async function openRequest() {
    setBusy(true);
    setError(null);
    try {
      const answer = await api.openVerification();
      setRequest(answer.request);
      setStep('documents');
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('الطلب ما اتفتحش.', 'The request did not open.'));
    } finally {
      setBusy(false);
    }
  }

  async function upload(type: string, file: File) {
    if (!request) return;
    setBusy(true);
    setError(null);
    try {
      await api.uploadVerificationDocument(request.id, type, file);
      await loadRequest();
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('المستند ما اترفعش.', 'The document did not upload.'));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!request) return;
    setBusy(true);
    setError(null);
    try {
      const answer = await api.submitVerification(request.id);
      setRequest(answer.request);
      setStep('status');
    } catch (caught) {
      setError(
        caught instanceof ApiRequestError
          ? caught.message === 'Some required documents are missing.'
            ? L('لسه فيه مستندات ناقصة.', 'Some documents are still missing.')
            : caught.message
          : L('الطلب ما اتبعتش.', 'The request was not sent.'),
      );
    } finally {
      setBusy(false);
    }
  }

  const sentTypes = new Set((request?.documents ?? []).filter((d) => ['UPLOADED', 'ACCEPTED'].includes(d.status)).map((d) => d.type));
  const missing = (request?.required ?? []).filter((type) => !sentTypes.has(type));
  const steps: Array<[Step, string, string]> = [
    ['kind', 'النوع', 'Type'],
    ['account', 'الحساب', 'Account'],
    ['details', 'بياناتك', 'Your details'],
    ['documents', 'المستندات', 'Documents'],
    ['review', 'المراجعة', 'Review'],
    ['status', 'الحالة', 'Status'],
  ];
  const currentIndex = steps.findIndex(([key]) => key === step);

  return (
    <PublicShell>
      <div className="joinpage">
        <header className="joinpage__head">
          <span className="joinpage__kicker">{L('انضم كمقدم خدمة', 'Join as a provider')}</span>
          <h1>{L('ابدأ شغلك على سهل', 'Start working on SAHL')}</h1>
          <p>
            {L(
              'ست خطوات: تختار نوعك، تعمل حساب، تحط بياناتك، ترفع المستندات، تبعت الطلب، وتتابع القرار. النشر بيفتح بعد موافقة الإدارة.',
              'Six steps: pick what you are, make an account, add your details, attach the papers, send the request, and follow the decision. Publishing opens after the administration approves.',
            )}
          </p>
        </header>

        <ol className="joinpage__steps" aria-label={L('خطوات الانضمام', 'The steps')}>
          {steps.map(([key, ar, en], index) => {
            const state = index === currentIndex ? 'is-current' : index < currentIndex ? 'is-done' : 'is-next';
            return (
              <li key={key} className={state} aria-current={index === currentIndex ? 'step' : undefined}>
                <span className="joinpage__stepnum" aria-hidden="true">
                  {index < currentIndex ? <CheckIcon size={13} /> : index + 1}
                </span>
                <span className="joinpage__steplabel">{L(ar, en)}</span>
              </li>
            );
          })}
        </ol>

        {error && <p className="joinpage__error" role="alert">{error}</p>}

        {step === 'kind' && (
          <section className="joinpage__kinds">
            {KINDS.map((entry) => (
              <button key={entry.key} type="button" className="joinpage__kind" onClick={() => pick(entry.key)}>
                <span className="joinpage__kindtitle">{L(entry.title[0], entry.title[1])}</span>
                <span className="joinpage__kindpitch">{L(entry.pitch[0], entry.pitch[1])}</span>
                <span className="joinpage__kindlabel">{L('بعد الموافقة', 'Once approved')}</span>
                <span className="joinpage__kindafter">{L(entry.after[0], entry.after[1])}</span>
                <span className="joinpage__kindlabel">{L('اللي هتحتاجه', 'What you will need')}</span>
                <span className="joinpage__kindneeds">{L(entry.needs[0], entry.needs[1])}</span>
                <span className="joinpage__kindgo">{L('ابدأ', 'Start')} <ArrowForwardIcon size={15} /></span>
              </button>
            ))}
          </section>
        )}

        {step === 'account' && chosen && wantedRole && authState.status === 'loading' && (
          <section className="joinpage__panel">
            <p>{L('بنجهّز حسابك…', 'Reading your account…')}</p>
          </section>
        )}

        {step === 'account' && chosen && wantedRole && authState.status !== 'loading' && (
          <section className="joinpage__panel">
            {user && user.role === wantedRole && (
              <>
                <h2>{L(`كمّل بحسابك يا ${user.fullName.split(' ')[0]}`, `Continue as ${user.fullName.split(' ')[0]}`)}</h2>
                <p>{L('انت داخل بحساب من النوع الصح، فمفيش حاجة تعملها هنا.', 'You are signed in with the right kind of account, so there is nothing to do here.')}</p>
                <Button onClick={() => void openRequest().then(() => setStep('details'))}>{L('كمّل', 'Continue')}</Button>
              </>
            )}

            {user && user.role !== wantedRole && (
              <>
                <h2>{L('الحساب اللي داخل بيه نوعه مختلف', 'This account is a different kind')}</h2>
                <p>
                  {L(
                    `انت داخل كـ«${user.role === 'STUDENT' ? 'طالب' : user.role === 'DRIVER' ? 'سواق' : user.role === 'PROPERTY_OWNER' ? 'صاحب سكن' : user.role === 'RESTAURANT_OWNER' ? 'صاحب مطعم' : 'إدارة'}»، والمسار ده لـ«${L(chosen.title[0], chosen.title[1])}». كل حساب بيفضل على نوعه، فالأسهل تخرج وتعمل حساب جديد بالنوع الصح.`,
                    `You are signed in as another kind of account, and this path is for ${chosen.title[1]}. An account keeps one role, so sign out and make one for this kind.`,
                  )}
                </p>
                <div className="joinpage__actions">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      void signOut().then(() => {
                        setStep('account');
                        void refresh();
                      });
                    }}
                  >
                    {L('اخرج وابدأ من جديد', 'Sign out and start again')}
                  </Button>
                  <Link className="joinpage__link" to={ROLE_HOME_PATH[user.role as Role]}>
                    {L('ارجع للوحتك', 'Back to your dashboard')}
                  </Link>
                </div>
              </>
            )}

            {!user && (
              <>
                <h2>{L(`حساب ${chosen.title[0]}`, `A ${chosen.title[1]} account`)}</h2>
                <p>{L('املأ البيانات، وهتكمّل على طول لرفع المستندات من غير ما تسيب الصفحة.', 'Fill this in and you go straight on to the documents, without leaving the page.')}</p>
                <form className="joinpage__form" onSubmit={createAccount} noValidate>
                  <Input name="fullName" label={L('الاسم الكامل', 'Full name')} autoComplete="name" required error={fields.fullName} />
                  <Input name="email" type="email" label={L('البريد الإلكتروني', 'Email')} autoComplete="email" dir="ltr" required error={fields.email} />
                  <Input name="phone" type="tel" label={L('الموبايل', 'Mobile')} autoComplete="tel" dir="ltr" required error={fields.phone} />
                  <Input name="password" type="password" label={L('كلمة السر', 'Password')} autoComplete="new-password" required error={fields.password} />
                  <Input name="city" label={L('المدينة', 'City')} defaultValue={L('طنطا', 'Tanta')} error={fields.city} />
                  {chosen.key !== 'RIDE' && (
                    <>
                      <Input name="businessName" label={L('اسم النشاط', 'Business name')} required error={fields.businessName} />
                      <Select name="businessType" label={L('نوع النشاط', 'Business type')} defaultValue={chosen.key === 'FOOD' ? 'RESTAURANT' : 'HOUSING'}>
                        {chosen.key === 'FOOD' ? (
                          <>
                            <option value="RESTAURANT">{L('مطعم', 'Restaurant')}</option>
                            <option value="CAFE">{L('كافيه', 'Café')}</option>
                            <option value="STORE">{L('متجر', 'Store')}</option>
                          </>
                        ) : (
                          <>
                            <option value="HOUSING">{L('سكن طلبة', 'Student housing')}</option>
                            <option value="STORE">{L('متجر', 'Store')}</option>
                            <option value="SERVICE_PROVIDER">{L('مقدم خدمة', 'Service provider')}</option>
                          </>
                        )}
                      </Select>
                      <Input name="area" label={L('المنطقة', 'Area')} required error={fields.area} />
                      <Input name="addressLine" label={L('العنوان', 'Address')} required error={fields.addressLine} />
                      <Input name="businessPhone" label={L('رقم التواصل', 'Contact number')} inputMode="tel" dir="ltr" required error={fields.businessPhone} />
                      <Textarea name="description" label={L('نبذة عن النشاط', 'About the business')} rows={3} maxLength={1000} />
                    </>
                  )}
                  <Button type="submit" loading={busy}>{L('اعمل الحساب وكمّل', 'Create the account and continue')}</Button>
                </form>
              </>
            )}
          </section>
        )}

        {step === 'details' && chosen && (
          <section className="joinpage__panel">
            <h2>{L('بياناتك', 'Your details')}</h2>
            {chosen.key === 'RIDE' ? (
              <>
                <p>{L('بيانات العربية اللي هتشتغل بيها. لازم تسجلها قبل ما تنشر أول رحلة.', 'The car you will drive. It has to be on record before you publish your first ride.')}</p>
                <form className="joinpage__form" onSubmit={addVehicle} noValidate>
                  <Input name="make" label={L('الماركة', 'Make')} required error={fields.make} />
                  <Input name="model" label={L('الموديل', 'Model')} required error={fields.model} />
                  <Input name="year" label={L('سنة الصنع', 'Year')} inputMode="numeric" dir="ltr" error={fields.year} />
                  <Input name="plateNumber" label={L('رقم اللوحة', 'Plate number')} dir="ltr" required error={fields.plateNumber} />
                  <Input name="color" label={L('اللون', 'Colour')} error={fields.color} />
                  <Input name="seats" label={L('عدد الكراسي', 'Seats')} inputMode="numeric" dir="ltr" defaultValue="4" error={fields.seats} />
                  <Button type="submit" loading={busy}>{L('احفظ وكمّل', 'Save and continue')}</Button>
                </form>
                <button type="button" className="joinpage__skip" onClick={() => setStep('documents')}>
                  {L('عندي عربية مسجلة بالفعل — كمّل', 'My car is already on record — continue')}
                </button>
              </>
            ) : (
              <>
                <p>
                  {L(
                    'البيانات اللي سجلتها مع الحساب هي اللي هتظهر للناس. راجعها هنا، ولو محتاج تعدلها ارجع لصفحة حسابك بعدين.',
                    'The details you gave with the account are what people will see. Check them here; you can change them from your account page later.',
                  )}
                </p>
                <dl className="joinpage__facts">
                  <div><dt>{L('الاسم', 'Name')}</dt><dd>{user?.fullName ?? '—'}</dd></div>
                  <div><dt>{L('البريد', 'Email')}</dt><dd dir="ltr">{user?.email ?? '—'}</dd></div>
                  <div><dt>{L('الموبايل', 'Mobile')}</dt><dd dir="ltr">{user?.phone ?? '—'}</dd></div>
                  <div><dt>{L('صورة الملف', 'Profile photo')}</dt><dd>{user?.avatarUrl ? L('مرفوعة', 'On file') : L('لسه مرفوعتش — تنفع ترفعها من صفحة حسابك', 'Not yet — add it from your account page')}</dd></div>
                </dl>
                <Button onClick={() => void openRequest()}>{L('كمّل للمستندات', 'Continue to the documents')}</Button>
              </>
            )}
          </section>
        )}

        {step === 'documents' && chosen && (
          <section className="joinpage__panel">
            <h2>{L('المستندات', 'Documents')}</h2>
            <p>
              {L(
                'صوّر كل مستند بوضوح. الصور بتتراجع من فريق التوثيق بس، وبتتشال منها بيانات الكاميرا قبل التخزين.',
                'Photograph each paper clearly. Only the verification team sees them, and camera data is stripped before storage.',
              )}
            </p>
            {!request ? (
              <Button onClick={() => void openRequest()} loading={busy}>{L('افتح طلب التوثيق', 'Open the verification request')}</Button>
            ) : (
              <>
                <ul className="joinpage__docs">
                  {(request.required.length ? request.required : Object.keys(DOCUMENT_NAMES)).map((type) => {
                    const name = DOCUMENT_NAMES[type] ?? [type, type];
                    const document = request.documents.find((d) => d.type === type && ['UPLOADED', 'ACCEPTED'].includes(d.status));
                    return (
                      <li key={type} className={document ? 'is-sent' : 'is-missing'}>
                        <span className="joinpage__docstate" aria-hidden="true">{document ? <CheckIcon size={15} /> : null}</span>
                        <span className="joinpage__docname">{L(name[0], name[1])}</span>
                        <span className="joinpage__docmeta">
                          {document
                            ? `${fileSize(document.sizeBytes, locale)} · ${new Date(document.uploadedAt).toLocaleDateString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB')}`
                            : L('لم يُرفع', 'Not attached')}
                        </span>
                        <input
                          ref={(element) => {
                            fileInputs.current[type] = element;
                          }}
                          type="file"
                          accept="image/jpeg,image/png,image/webp,application/pdf"
                          hidden
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void upload(type, file);
                            event.target.value = '';
                          }}
                        />
                        <button type="button" className="joinpage__docbtn" disabled={busy} onClick={() => fileInputs.current[type]?.click()}>
                          {document ? L('استبدال', 'Replace') : L('ارفع', 'Attach')}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <div className="joinpage__actions">
                  <Button onClick={() => setStep('review')} disabled={busy}>
                    {missing.length ? L(`كمّل (فاضل ${missing.length})`, `Continue (${missing.length} left)`) : L('كمّل للمراجعة', 'Continue to review')}
                  </Button>
                </div>
              </>
            )}
          </section>
        )}

        {step === 'review' && chosen && request && (
          <section className="joinpage__panel">
            <h2>{L('قبل ما تبعت', 'Before you send')}</h2>
            <dl className="joinpage__facts">
              <div><dt>{L('النوع', 'Kind')}</dt><dd>{L(chosen.title[0], chosen.title[1])}</dd></div>
              <div><dt>{L('الحساب', 'Account')}</dt><dd>{user?.fullName ?? '—'}</dd></div>
              <div><dt>{L('المستندات', 'Documents')}</dt><dd>{sentTypes.size} / {request.required.length}</dd></div>
            </dl>
            {missing.length > 0 && (
              <p className="joinpage__warn">
                {L(
                  `فاضل ${missing.length} مستند. تقدر تبعت بعد ما ترفعهم، أو ترجع تكملهم بعدين — الطلب هيفضل محفوظ.`,
                  `${missing.length} documents are still missing. You can send once they are attached, or come back later; the request is saved.`,
                )}
              </p>
            )}
            <div className="joinpage__actions">
              <Button onClick={() => void submit()} loading={busy} disabled={missing.length > 0}>
                {L('ابعت الطلب للمراجعة', 'Send the request for review')}
              </Button>
              <Button variant="ghost" onClick={() => setStep('documents')}>{L('ارجع للمستندات', 'Back to the documents')}</Button>
            </div>
          </section>
        )}

        {step === 'status' && request && (
          <section className="join__panel join__status">
            <h2>{L('حالة طلبك', 'Your request')}</h2>
            <p className="joinpage__badge" data-status={request.status}>
              {statusText(STATUS, request.status, locale)}
            </p>
            <p className="joinpage__next">
              {L(NEXT_STEP[request.status]?.[0] ?? '', NEXT_STEP[request.status]?.[1] ?? '')}
            </p>
            {request.decisionReason && (
              <p className="joinpage__reason"><span>{L('ملاحظة المراجعة', 'Review note')}</span>{request.decisionReason}</p>
            )}
            <div className="joinpage__actions">
              {request.status === 'VERIFIED' && wantedRole && (
                <Button onClick={() => navigate(ROLE_HOME_PATH[wantedRole])}>{L('افتح لوحتي', 'Open my dashboard')}</Button>
              )}
              {['NOT_SUBMITTED', 'ADDITIONAL_DOCUMENTS_REQUIRED'].includes(request.status) && (
                <Button onClick={() => setStep('documents')}>{L('ارفع المستند المطلوب', 'Attach what was asked for')}</Button>
              )}
              <Button variant="ghost" onClick={() => void loadRequest()}>{L('حدّث الحالة', 'Refresh')}</Button>
            </div>
          </section>
        )}
      </div>
    </PublicShell>
  );
}
