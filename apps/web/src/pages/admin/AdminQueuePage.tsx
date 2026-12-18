import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { DashboardShell } from '../../components/layout/Shell';
import { api, ApiRequestError, type AdminQueueRow } from '../../lib/api';

const ROLE: Record<string, [string, string]> = {
  DRIVER: ['سائق', 'Driver'],
  PROPERTY_OWNER: ['صاحب سكن', 'Property owner'],
  RESTAURANT_OWNER: ['صاحب نشاط', 'Business owner'],
  STUDENT: ['طالب', 'Student'],
  ADMIN: ['إدارة', 'Admin'],
};

const DOCUMENT: Record<string, [string, string]> = {
  NATIONAL_ID_FRONT: ['البطاقة الشخصية', 'National ID'],
  DRIVING_LICENSE: ['رخصة القيادة', 'Driving licence'],
  VEHICLE_REGISTRATION: ['رخصة السيارة', 'Vehicle registration'],
  PROPERTY_DEED: ['ملكية العقار', 'Ownership paper'],
  COMMERCIAL_REGISTER: ['السجل التجاري', 'Commercial register'],
  TAX_CARD: ['البطاقة الضريبية', 'Tax card'],
};

function fileSize(bytes: number, locale: 'ar' | 'en'): string {
  if (bytes < 1024) return locale === 'ar' ? `${bytes} بايت` : `${bytes} bytes`;
  const kb = bytes / 1024;
  return kb < 1024 ? `${Math.round(kb)} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

export function AdminQueuePage() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [rows, setRows] = useState<AdminQueueRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [decision, setDecision] = useState<'APPROVE' | 'REJECT' | 'REQUEST_DOCUMENTS'>('APPROVE');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.adminQueue('PENDING_REVIEW');
      setRows(data.queue);
      setSelected((current) => current ?? data.queue[0]?.id ?? null);
      setError(null);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : 'Unexpected error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const active = rows?.find((row) => row.id === selected) ?? null;

  async function decide() {
    if (!active) return;
    setBusy(true);
    setMessage(null);
    try {
      await api.adminDecision(active.id, {
        decision,
        reason: reason.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      setReason('');
      setNotes('');
      setDecision('APPROVE');
      setSelected(null);
      await load();
      setMessage(L('تم تسجيل القرار.', 'Decision recorded.'));
    } catch (caught) {
      setMessage(caught instanceof ApiRequestError ? caught.message : 'Unexpected error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <DashboardShell role="ADMIN" activeKey="queue" title={L('طلبات التوثيق', 'Verification requests')}>
    <div className="vfy vfy--admin">
      <header className="vfy__head">
        <span className="vfy__kicker">{L('الإدارة', 'Administration')}</span>
        <h1>{L('طلبات التوثيق', 'Verification requests')}</h1>
        <p>
          {L(
            'الأقدم الأول. افتح الطلب، شوف المستندات، وبعدها قرر: موافقة، رفض بسبب، أو طلب مستند تاني.',
            'Oldest first. Open a request, read the documents, then decide: approve, reject with a reason, or ask for another document.',
          )}
        </p>
      </header>

      {error && <p className="vfy__note vfy__note--error">{error}</p>}
      {rows && rows.length === 0 && (
        <p className="vfy__note">{L('مفيش طلبات مستنية المراجعة دلوقتي.', 'Nothing is waiting for review right now.')}</p>
      )}

      {rows && rows.length > 0 && (
        <div className="vfy__split">
          <ul className="vfy__queue">
            {rows.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  className={row.id === selected ? 'is-active' : ''}
                  onClick={() => setSelected(row.id)}
                >
                  <span className="vfy__queue-name">{row.applicant.fullName}</span>
                  <span className="vfy__queue-meta">
                    {L(...(ROLE[row.role] ?? [row.role, row.role]))} ·{' '}
                    {new Date(row.submittedAt).toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-GB')} ·{' '}
                    {row.documents.length} {L('مستند', 'documents')}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {active && (
            <section className="vfy__detail">
              <header>
                <h2>{active.applicant.fullName}</h2>
                <span>
                  {L(...(ROLE[active.role] ?? [active.role, active.role]))} · {active.applicant.email}
                </span>
              </header>

              <ul className="vfy__doclist">
                {active.documents.map((document) => (
                  <li key={document.id}>
                    <span>{L(...(DOCUMENT[document.type] ?? [document.type, document.type]))}</span>
                    <span className="vfy__doclist-meta">
                      {document.mimeType.split('/')[1]?.toUpperCase()} · {fileSize(document.sizeBytes, locale)}
                    </span>
                    <a href={api.documentUrl(document.id)} target="_blank" rel="noreferrer">
                      {L('افتح', 'Open')}
                    </a>
                  </li>
                ))}
              </ul>

              <div className="vfy__decision">
                <div className="vfy__segmented" role="group" aria-label={L('القرار', 'Decision')}>
                  {(
                    [
                      ['APPROVE', 'موافقة', 'Approve'],
                      ['REQUEST_DOCUMENTS', 'اطلب مستند', 'Ask for a document'],
                      ['REJECT', 'رفض', 'Reject'],
                    ] as const
                  ).map(([value, ar, en]) => (
                    <button
                      key={value}
                      type="button"
                      className={decision === value ? 'is-active' : ''}
                      onClick={() => setDecision(value)}
                    >
                      {L(ar, en)}
                    </button>
                  ))}
                </div>

                {decision !== 'APPROVE' && (
                  <label className="vfy__field">
                    <span>{L('السبب (مطلوب، ويظهر لمقدم الطلب)', 'Reason (required, shown to the applicant)')}</span>
                    <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} />
                  </label>
                )}

                <label className="vfy__field">
                  <span>{L('ملاحظة داخلية (لا تظهر لأحد)', 'Internal note (never shown)')}</span>
                  <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} />
                </label>

                <button
                  type="button"
                  className="vfy__button"
                  onClick={decide}
                  disabled={busy || (decision !== 'APPROVE' && reason.trim().length === 0)}
                >
                  {busy ? L('بنسجّل…', 'Recording…') : L('سجّل القرار', 'Record the decision')}
                </button>
              </div>
            </section>
          )}
        </div>
      )}

      {message && <p className="vfy__note">{message}</p>}
    </div>
    </DashboardShell>
  );
}
