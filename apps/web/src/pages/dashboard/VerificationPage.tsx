import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError, type VerificationRequestView } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';
import { DashboardShell } from '../../components/layout/Shell';
import { ArrowForwardIcon, CheckIcon } from '../../components/icons';
import { DOCUMENT_NAMES, STATUS, fileSize } from '../../lib/verificationCopy';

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
  const attached = (request?.documents ?? []).filter((d) => ['UPLOADED', 'ACCEPTED'].includes(d.status));
  const sentTypes = new Set(attached.map((d) => d.type));
  /* A request marked verified with nothing on file is not verified: the state
     is read from the documents, not from a flag that can outlive them. The page
     used to say «موثّق» and «٠/٢ مرفوع» in the same breath (owner, 25 Dec 2026). */
  /* Verified means every paper the role needs is on file, not that one of them
     is: a driver read «موثّق» at the top and «رخصة القيادة: مطلوب» under it
     (owner, 25 Dec 2026). */
  const needed = request?.required ?? [];
  const allAttached = needed.length > 0 && needed.every((type) => sentTypes.has(type));
  const verifiedForReal = request?.status === 'VERIFIED' && allAttached;
  const missingEverything = request?.status === 'VERIFIED' && !allAttached;
  /* The reader can ask for a better copy after the request was sent, so a
     document it flagged stays replaceable without waiting for the admin. */
  const flagged = (request?.documents ?? []).some(
    (d) => ['UPLOADED', 'ACCEPTED'].includes(d.status) && ['UNCLEAR', 'MISMATCH', 'SUSPECTED'].includes(d.aiVerdict ?? ''),
  );
  const editable =
    !request ||
    ['NOT_SUBMITTED', 'ADDITIONAL_DOCUMENTS_REQUIRED'].includes(request.status) ||
    missingEverything ||
    flagged;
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
          {/* A student was told to prove "the business is yours", which is a
              sentence about a shop, on a page about a student card (review,
              25 Dec 2026). The line follows the account. */}
          {user?.role === 'STUDENT'
            ? L(
                'الإدارة بتراجع المستندات اللي بتثبت إنك طالب في جامعة طنطا، عشان حسابك يبقى موثّق وتقدر تحجز وتطلب من غير قيود. المستندات دي بيشوفها فريق المراجعة بس.',
                'The administration reviews the documents that prove you are a Tanta University student, so your account is verified and you can book and order without limits. Only the review team sees them.',
              )
            : L(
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
              <strong className="vfy__state-value">
                {missingEverything
                  ? L('محتاج مستندات', 'Documents needed')
                  : verifiedForReal
                    ? L('موثّق', 'Verified')
                    : L(status[0], status[1])}
              </strong>
              <span className="vfy__state-hint">
                {missingEverything
                  ? L('الحساب مش موثّق لحد ما ترفع المستندات المطلوبة وتتقبل.', 'The account is not verified until the required documents are uploaded and accepted.')
                  : L(status[2], status[3])}
              </span>
              {request.status === 'PENDING_REVIEW' && (
                <span className="vfy__state-hint">
                  {L('المراجعة بتاخد لحد ٧٢ ساعة، وهتلاقي الرد في إشعاراتك.', 'Review takes up to 72 hours; the answer arrives in your notifications.')}
                </span>
              )}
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
                            locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB',
                          )}`
                        : L('لم يُرفع', 'Not attached')}
                    </span>
                    {/* What the automated reader said, in the owner's words: a
                        clear copy needed is not a refusal, and a refusal says
                        why (research P0-2/P0-3, 25 Dec 2026). */}
                    {document && document.aiVerdict && document.aiVerdict !== 'CLEAR' && (
                      <span className={`vfy__doc-note vfy__doc-note--${document.aiVerdict.toLowerCase()}`}>
                        {document.aiVerdict === 'UNCLEAR'
                          ? L('الصورة مش واضحة', 'The copy is not clear')
                          : document.aiVerdict === 'MISMATCH'
                            ? L('محتاج مراجعة بشرية', 'Needs a human review')
                            : L('مرفوض', 'Refused')}
                        {document.aiReason ? `: ${document.aiReason}` : ''}
                        {(document.aiProblems ?? []).length > 0 ? ` · ${(document.aiProblems ?? []).join(' · ')}` : ''}
                      </span>
                    )}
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
              {L('JPEG أو PNG أو PDF، وبحد أقصى ٤ ميجابايت للملف.', 'JPEG, PNG or PDF, up to 4 MB per file.')}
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

          {verifiedForReal && (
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
