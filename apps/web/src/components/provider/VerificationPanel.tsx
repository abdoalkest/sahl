import { useEffect, useRef, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError } from '../../lib/api';
import { OpsSection } from '../layout/OpsShell';

/**
 * The provider's own path to the check mark.
 *
 * The API has always taken a verification request and its papers; nothing in the
 * interface could open one, so a landlord or a restaurant could never become
 * "verified" without the desk doing it by hand (owner, 25 Dec 2026). This panel
 * opens the request, lists exactly the papers that role needs, and uploads them.
 */
type Summary = {
  id: string;
  role: string;
  status: string;
  submittedAt: string;
  decisionReason: string | null;
  required: string[];
  documents: Array<{ id: string; type: string; status: string; aiVerdict?: string | null; aiReason?: string | null }>;
};

const WORDS: Record<string, [string, string]> = {
  NATIONAL_ID_FRONT: ['البطاقة الشخصية (وش)', 'National ID (front)'],
  NATIONAL_ID_BACK: ['البطاقة الشخصية (ضهر)', 'National ID (back)'],
  DRIVING_LICENSE: ['رخصة القيادة', 'Driving licence'],
  VEHICLE_REGISTRATION: ['رخصة العربية', 'Vehicle registration'],
  PROPERTY_DEED: ['عقد الملكية', 'Property deed'],
  COMMERCIAL_REGISTER: ['السجل التجاري', 'Commercial register'],
  TAX_CARD: ['البطاقة الضريبية', 'Tax card'],
  STUDENT_CARD: ['كارنيه الطالب', 'Student card'],
  STUDENT_ID: ['كارنيه الطالب', 'Student card'],
  OTHER: ['مستند تاني', 'Another document'],
};

const STATUS: Record<string, [string, string]> = {
  NOT_SUBMITTED: ['لسه ما قدمتش', 'Not submitted'],
  PENDING_REVIEW: ['مستني المراجعة', 'Waiting for review'],
  UNDER_REVIEW: ['تحت المراجعة', 'Under review'],
  ADDITIONAL_DOCUMENTS_REQUIRED: ['محتاج مستندات زيادة', 'More documents needed'],
  APPROVED: ['موثّق', 'Verified'],
  REJECTED: ['مرفوض', 'Rejected'],
  /* The request says verified and the papers are not there. One of the two is
     wrong, and the screen must not print both (owner, 25 Dec 2026). */
  INCOMPLETE: ['موثّق — وناقص مستندات', 'Verified — documents missing'],
};

export function VerificationPanel({ role }: { role: 'PROPERTY_OWNER' | 'RESTAURANT_OWNER' | 'DRIVER' }) {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const word = (type: string) => L(WORDS[type]?.[0] ?? type, WORDS[type]?.[1] ?? type);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const files = useRef<Record<string, File | null>>({});

  const load = () =>
    api
      .verificationMine()
      .then((answer) => setSummary((answer.request ?? null) as Summary | null))
      .catch(() => setSummary(null));

  useEffect(() => {
    void load();
  }, []);

  const open = async () => {
    setBusy('open');
    setNote(null);
    try {
      const answer = await api.openVerification();
      setSummary(answer.request as Summary);
    } catch (error) {
      setNote(error instanceof ApiRequestError ? error.message : L('الطلب ما اتفتحش.', 'The request did not open.'));
    } finally {
      setBusy(null);
    }
  };

  const upload = async (type: string) => {
    const file = files.current[type];
    if (!file || !summary) return;
    setBusy(type);
    setNote(null);
    try {
      await api.uploadVerificationDocument(summary.id, type, file);
      setNote(L(`اترفع: ${word(type)}.`, `Uploaded: ${word(type)}.`));
      await load();
    } catch (error) {
      setNote(error instanceof ApiRequestError ? error.message : L('الرفع ما تمّش.', 'The upload did not go through.'));
    } finally {
      setBusy(null);
    }
  };

  const uploaded = new Set(summary?.documents.map((document) => document.type) ?? []);
  const missing = summary ? summary.required.filter((type) => !uploaded.has(type)) : [];
  /* The badge and the list are one fact: a request marked verified with a
     required paper still missing is not «موثّق» on its own. */
  const raw = summary?.status ?? 'NOT_SUBMITTED';
  const status = missing.length > 0 && (raw === 'APPROVED' || raw === 'VERIFIED') ? 'INCOMPLETE' : raw;

  return (
    <OpsSection
      title={L(`توثيق حسابك (${L('مقدم خدمة', 'provider')})`, 'Verify your account')}
      note={L(
        'التوثيق هو اللي بيحط علامة الصح جنب اسمك وبيخلي الطلبة يثقوا فيك. ارفع الأوراق المطلوبة وهنراجعها.',
        'Verification is what puts the check beside your name and makes students trust you. Upload the papers and we review them.',
      )}
    >
      <p className="ops__note">
        {L('الحالة: ', 'Status: ')}
        <b>{L(STATUS[status]?.[0] ?? status, STATUS[status]?.[1] ?? status)}</b>
        {summary?.decisionReason ? ` — ${summary.decisionReason}` : ''}
      </p>
      {!summary && (
        <div className="ops__formfoot">
          <button className="ops__act ops__act--solid" type="button" disabled={busy === 'open'} onClick={() => void open()}>
            {L('افتح طلب توثيق', 'Open a verification request')}
          </button>
        </div>
      )}
      {summary && status !== 'APPROVED' && (
        <ul className="ops__list">
          {summary.required.map((type) => (
            <li className="ops__row" key={type}>
              <div>
                <p className="ops__rowtitle">{word(type)}</p>
                <p className="ops__rowmeta">{uploaded.has(type) ? L('مرفوع ✓', 'Uploaded ✓') : L('مطلوب', 'Required')}</p>
                {/* What the automated reader said, in the owner's words: a copy
                    that is not clear is not a refusal (research P0-3). */}
                {(() => {
                  const doc = summary.documents.find((d) => d.type === type && ['UPLOADED', 'ACCEPTED'].includes(d.status));
                  if (!doc?.aiVerdict || doc.aiVerdict === 'CLEAR') return null;
                  return (
                    <p className={`vfy__doc-note vfy__doc-note--${doc.aiVerdict.toLowerCase()}`}>
                      {doc.aiVerdict === 'UNCLEAR'
                        ? L('الصورة مش واضحة', 'The copy is not clear')
                        : doc.aiVerdict === 'MISMATCH'
                          ? L('محتاج مراجعة بشرية', 'Needs a human review')
                          : L('مرفوض', 'Refused')}
                      {doc.aiReason ? `: ${doc.aiReason}` : ''}
                    </p>
                  );
                })()}
                <input
                  type="file"
                  accept="image/jpeg,image/png,application/pdf"
                  onChange={(event) => {
                    files.current[type] = event.target.files?.[0] ?? null;
                  }}
                  aria-label={word(type)}
                />
              </div>
              <div className="ops__rowend">
                <button className="ops__act" type="button" disabled={busy === type} onClick={() => void upload(type)}>
                  {busy === type ? '…' : L('ارفع', 'Upload')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {status === 'APPROVED' && (
        <p className="ops__note">{L('حسابك موثّق، وعلامة الصح ظاهرة جنب اسمك للطلبة.', 'Your account is verified, and the check shows beside your name.')}</p>
      )}
      {note && <p className="ops__note">{note}</p>}
      <p className="ops__rowmeta">
        {L(
          'بيتقبل JPG أو PNG أو PDF لحد ٥ ميجا للمستند. المستندات مش بتظهر للعامة، والمراجعة بتسجّل مين شافها وقرر.',
          'JPG, PNG or PDF up to 5 MB per document. Documents are never shown publicly, and the review records who saw them and decided.',
        )}
      </p>
    </OpsSection>
  );
}
