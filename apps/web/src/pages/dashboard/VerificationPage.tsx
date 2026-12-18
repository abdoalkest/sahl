import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError, type VerificationRequestView } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { DashboardShell } from '../../components/layout/Shell';
import { ArrowForwardIcon, CheckIcon } from '../../components/icons';

const DOCUMENT_NAMES: Record<string, [string, string]> = {
  NATIONAL_ID_FRONT: ['البطاقة الشخصية', 'National ID'],
  NATIONAL_ID_BACK: ['ظهر البطاقة', 'National ID (back)'],
  DRIVING_LICENSE: ['رخصة القيادة', 'Driving licence'],
  VEHICLE_REGISTRATION: ['رخصة السيارة', 'Vehicle registration'],
  VEHICLE_INSURANCE: ['تأمين السيارة', 'Vehicle insurance'],
  STUDENT_CARD: ['كارنيه الطالب', 'Student card'],
  PROFILE_PHOTO: ['صورة شخصية', 'Profile photo'],
  PROPERTY_DEED: ['ملكية العقار', 'Property ownership paper'],
  RENTAL_RIGHT_PROOF: ['حق التأجير', 'Right to rent'],
  COMMERCIAL_REGISTER: ['السجل التجاري', 'Commercial register'],
  TAX_CARD: ['البطاقة الضريبية', 'Tax card'],
  BUSINESS_AUTHORIZATION: ['تفويض النشاط', 'Business authorisation'],
};

const STATUS: Record<string, [string, string, string, string]> = {
  NOT_SUBMITTED: ['مسودة', 'Draft', 'المستندات لسه ما اتبعتتش للمراجعة', 'documents not sent yet'],
  PENDING_REVIEW: ['قيد المراجعة', 'In review', 'الإدارة بتراجع المستندات دلوقتي', 'the administration is looking at it'],
  UNDER_REVIEW: ['قيد المراجعة', 'In review', 'الإدارة بتراجع المستندات دلوقتي', 'the administration is looking at it'],
  ADDITIONAL_DOCUMENTS_REQUIRED: ['مطلوب مستند إضافي', 'More documents needed', 'اقرا الملاحظة تحت وارفع المطلوب تاني', 'read the note below and send it again'],
  VERIFIED: ['موثّق', 'Verified', 'تقدر تنشر إعلاناتك دلوقتي', 'your listings can be published'],
  REJECTED: ['مرفوض', 'Rejected', 'اقرا السبب تحت', 'read the reason below'],
};

function fileSize(bytes: number, locale: 'ar' | 'en'): string {
  if (bytes < 1024) return locale === 'ar' ? `${bytes} بايت` : `${bytes} bytes`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

export function VerificationPage() {
  const { locale } = useLocale();
  const { user } = useAuth();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; request?: VerificationRequestView | null; message?: string }>({
    status: 'loading',
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  const load = useCallback(async () => {
    try {
      const data = await api.verificationMine();
      setState({ status: 'ready', request: data.request });
    } catch (error) {
      setState({
        status: 'error',
        message: error instanceof ApiRequestError ? error.message : 'Unexpected error',
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function start() {
    setBusy('open');
    setNotice(null);
    try {
      const data = await api.openVerification();
      setState({ status: 'ready', request: data.request });
    } catch (error) {
      setNotice(error instanceof ApiRequestError ? error.message : 'Unexpected error');
    } finally {
      setBusy(null);
    }
  }

  async function upload(type: string, file: File) {
    if (!state.request) return;
    setBusy(type);
    setNotice(null);
    try {
      await api.uploadVerificationDocument(state.request.id, type, file);
      await load();
    } catch (error) {
      setNotice(error instanceof ApiRequestError ? error.message : 'Unexpected error');
    } finally {
      setBusy(null);
    }
  }

  async function submit() {
    if (!state.request) return;
    setBusy('submit');
    setNotice(null);
    try {
      const data = await api.submitVerification(state.request.id);
      setState({ status: 'ready', request: data.request });
    } catch (error) {
      const details = error instanceof ApiRequestError ? error : null;
      setNotice(
        details?.message === 'Some required documents are missing.'
          ? L('لسه فيه مستندات ناقصة، ارفعها الأول.', 'Some documents are still missing.')
          : details?.message ?? 'Unexpected error',
      );
    } finally {
      setBusy(null);
    }
  }

  const request = state.request ?? null;
  const status = request ? STATUS[request.status] ?? [request.status, request.status, '', ''] : null;
  const sentTypes = new Set(
    (request?.documents ?? []).filter((d) => ['UPLOADED', 'ACCEPTED'].includes(d.status)).map((d) => d.type),
  );
  const editable = !request || ['NOT_SUBMITTED', 'ADDITIONAL_DOCUMENTS_REQUIRED'].includes(request.status);
  const missing = (request?.required ?? []).filter((type) => !sentTypes.has(type));

  const role = (user?.role ?? 'STUDENT') as 'DRIVER' | 'PROPERTY_OWNER' | 'RESTAURANT_OWNER' | 'STUDENT';
  return (
    <DashboardShell
      role={role}
      activeKey="verification"
      title={L('التوثيق', 'Verification')}
      subtitle={user?.fullName}
    >
    <div className="vfy">
      <header className="vfy__head">
        <span className="vfy__kicker">{L('التوثيق', 'Verification')}</span>
        <h1>{L('توثيق حسابك', 'Verify your account')}</h1>
        <p>
          {L(
            'قبل ما يظهر أي إعلان باسمك، الإدارة بتراجع المستندات اللي بتثبت إنك صاحب النشاط. المستندات دي بيشوفها فريق المراجعة بس.',
            'Before anything you publish appears under your name, the administration reviews the documents that prove the business is yours. Only the review team sees them.',
          )}
        </p>
      </header>

      {state.status === 'loading' && <p className="vfy__note">{L('بنجهّز حالة حسابك…', 'Loading your state…')}</p>}
      {state.status === 'error' && <p className="vfy__note vfy__note--error">{state.message}</p>}

      {state.status === 'ready' && !request && (
        <section className="vfy__start">
          <p>
            {L(
              'لسه مفيش طلب توثيق على حسابك. افتح طلب، ارفع المستندات المطلوبة، وبعدها ابعتهم للمراجعة.',
              'There is no verification request on your account yet. Open one, attach what is asked for, then send it for review.',
            )}
          </p>
          <button type="button" className="vfy__button" onClick={start} disabled={busy === 'open'}>
            {L('افتح طلب توثيق', 'Open a verification request')}
            <ArrowForwardIcon size={16} />
          </button>
        </section>
      )}

      {request && status && (
        <>
          <section className="vfy__state" aria-live="polite">
            <div>
              <span className="vfy__state-label">{L('حالة الطلب', 'Request state')}</span>
              <strong className="vfy__state-value">{L(status[0], status[1])}</strong>
              <span className="vfy__state-hint">{L(status[2], status[3])}</span>
            </div>
            {request.decisionReason && (
              <p className="vfy__reason">
                <span>{L('ملاحظة المراجعة', 'Review note')}</span>
                {request.decisionReason}
              </p>
            )}
          </section>

          <section className="vfy__docs">
            <div className="vfy__docs-head">
              <h2>{L('المستندات', 'Documents')}</h2>
              <span>
                {sentTypes.size}/{request.required.length} {L('مرفوع', 'attached')}
              </span>
            </div>
            <ul>
              {request.required.map((type) => {
                const name = DOCUMENT_NAMES[type] ?? [type, type];
                const document = request.documents.find(
                  (d) => d.type === type && ['UPLOADED', 'ACCEPTED'].includes(d.status),
                );
                return (
                  <li key={type} className={document ? 'is-sent' : 'is-missing'}>
                    <span className="vfy__doc-state" aria-hidden="true">
                      {document ? <CheckIcon size={15} /> : null}
                    </span>
                    <span className="vfy__doc-name">{L(name[0], name[1])}</span>
                    <span className="vfy__doc-meta">
                      {document
                        ? `${fileSize(document.sizeBytes, locale)} · ${new Date(document.uploadedAt).toLocaleDateString(
                            locale === 'ar' ? 'ar-EG' : 'en-GB',
                          )}`
                        : L('لم يُرفع', 'Not attached')}
                    </span>
                    {editable ? (
                      <>
                        <input
                          ref={(node) => {
                            fileInputs.current[type] = node;
                          }}
                          type="file"
                          accept="image/jpeg,image/png,application/pdf"
                          hidden
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void upload(type, file);
                            event.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          className="vfy__doc-action"
                          onClick={() => fileInputs.current[type]?.click()}
                          disabled={busy === type}
                        >
                          {busy === type
                            ? L('بنرفع…', 'Uploading…')
                            : document
                              ? L('استبدال', 'Replace')
                              : L('ارفع', 'Attach')}
                        </button>
                      </>
                    ) : (
                      <span className="vfy__doc-action vfy__doc-action--static">
                        {document ? L('مرفوع', 'Attached') : '—'}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="vfy__hint">
              {L('JPEG أو PNG أو PDF، وبحد أقصى ٥ ميجابايت للملف.', 'JPEG, PNG or PDF, up to 5 MB per file.')}
            </p>
          </section>

          {editable && (
            <section className="vfy__submit">
              <div>
                <strong>
                  {missing.length === 0
                    ? L('كل المستندات المطلوبة مرفوعة.', 'Everything asked for is attached.')
                    : `${L('ناقص', 'Still missing')}: ${missing
                        .map((type) => L(...(DOCUMENT_NAMES[type] ?? [type, type])))
                        .join('، ')}`}
                </strong>
                <span>
                  {L(
                    'بعد الإرسال مش هتقدر تغيّر المستندات لحد ما المراجعة ترد.',
                    'After sending, documents are locked until the review answers.',
                  )}
                </span>
              </div>
              <button
                type="button"
                className="vfy__button"
                onClick={submit}
                disabled={missing.length > 0 || busy === 'submit'}
              >
                {busy === 'submit' ? L('بنبعت…', 'Sending…') : L('ابعت للمراجعة', 'Send for review')}
                <ArrowForwardIcon size={16} />
              </button>
            </section>
          )}

          {request.status === 'VERIFIED' && (
            <section className="vfy__done">
              <CheckIcon size={18} />
              <div>
                <strong>{L('حسابك موثّق.', 'Your account is verified.')}</strong>
                <span>
                  {L('تقدر تنشر إعلانك دلوقتي من صفحة الخدمة.', 'You can publish from your service page now.')}
                </span>
              </div>
              <Link to="/dashboard" className="vfy__doc-action">
                {L('لوحة التحكم', 'Dashboard')}
              </Link>
            </section>
          )}
        </>
      )}

      {notice && (
        <p className="vfy__note vfy__note--error" role="status">
          {notice}
        </p>
      )}
    </div>
    </DashboardShell>
  );
}
