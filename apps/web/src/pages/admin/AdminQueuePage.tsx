import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { ReviewQueueBoard } from '../../components/dashboard/ReviewQueueBoard';
import { OpsShell } from '../../components/layout/OpsShell';
import { DOCUMENT_NAMES } from '../../lib/verificationCopy';
import { api, ApiRequestError, type AdminQueueRow, type AdminPropertyRow, type AdminVehicleRow } from '../../lib/api';

const ROLE: Record<string, [string, string]> = {
  DRIVER: ['سائق', 'Driver'],
  PROPERTY_OWNER: ['صاحب سكن', 'Property owner'],
  RESTAURANT_OWNER: ['صاحب نشاط', 'Business owner'],
  STUDENT: ['طالب', 'Student'],
  ADMIN: ['إدارة', 'Admin'],
};

const DOCUMENT = DOCUMENT_NAMES;

/* The reasons an admin actually gives, in one list: a refusal is read by the
   person it refuses, so the same situation has to read the same way every time.
   The box under the list stays free text for anything the list misses
   (review, 25 Dec 2026). */
const REASONS: Record<'person' | 'car' | 'unit', ReadonlyArray<readonly [string, string]>> = {
  person: [
    ['صورة مش واضحة', 'The copy is not clear'],
    ['بيانات مش مطابقة', 'The details do not match'],
    ['مستند منتهي', 'The document has expired'],
    ['مستند مش بتاع النشاط', 'The document does not belong to the business'],
    ['تزوير مشتبه', 'Suspected forgery'],
    ['سبب تاني', 'Another reason'],
  ],
  car: [
    ['رخصة العربية منتهية', 'The vehicle registration has expired'],
    ['صورة العربية مش واضحة', 'The car photo is not clear'],
    ['بيانات اللوحة مش مطابقة', 'The plate does not match the details'],
  ],
  unit: [
    ['صور الوحدة مش واضحة', 'The unit photos are not clear'],
    ['العنوان مش مكتمل', 'The address is incomplete'],
    ['السعر مش مظبوط', 'The price is not right'],
    ['الوحدة مش متاحة دلوقتي', 'The unit is not available now'],
  ],
};

function ReasonList({ options, onPick }: { options: ReadonlyArray<readonly [string, string]>; onPick: (text: string) => void }) {
  const { locale } = useLocale();
  return (
    <div className="vfy__reasons">
      {options.map(([ar, en]) => (
        <button key={ar} type="button" className="vfy__reasonchip" onClick={() => onPick(locale === 'ar' ? ar : en)}>
          {locale === 'ar' ? ar : en}
        </button>
      ))}
    </div>
  );
}

function fileSize(bytes: number, locale: 'ar' | 'en'): string {
  if (bytes < 1024) return locale === 'ar' ? `${bytes} بايت` : `${bytes} bytes`;
  const kb = bytes / 1024;
  return kb < 1024 ? `${Math.round(kb)} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

export function AdminQueuePage() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [status, setStatus] = useState<'PENDING_REVIEW' | 'VERIFIED' | 'REJECTED'>('PENDING_REVIEW');
  const [rows, setRows] = useState<AdminQueueRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [decision, setDecision] = useState<'APPROVE' | 'REJECT' | 'REQUEST_DOCUMENTS'>('APPROVE');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [cars, setCars] = useState<AdminVehicleRow[] | null>(null);
  const [carReasons, setCarReasons] = useState<Record<string, string>>({});
  const [units, setUnits] = useState<AdminPropertyRow[] | null>(null);
  const [unitReasons, setUnitReasons] = useState<Record<string, string>>({});
  const [unitMessage, setUnitMessage] = useState<string | null>(null);
  const [carMessage, setCarMessage] = useState<string | null>(null);
  /* A document whose bytes are not on the server used to open a new tab that
     said "that document is no longer stored", which left the desk approving an
     applicant it could not see (review, 23 Dec 2026). The file is read here
     first, and a missing one is said in the row itself. */
  const [docError, setDocError] = useState<string | null>(null);
  const [docBusy, setDocBusy] = useState<string | null>(null);

  async function openDocument(documentId: string) {
    setDocBusy(documentId);
    setDocError(null);
    try {
      const response = await fetch(api.documentUrl(documentId), { credentials: 'include' });
      if (!response.ok) {
        setDocError(
          L(
            'الملف ده مش متخزن على السيرفر، فمفيش حاجة تتفتح. استخدم «اطلب مستندات» تحت واطلب من المتقدم يرفعه تاني — متوافقش على طول من غير ما تشوف الورق.',
            'This file is not on the server, so there is nothing to open. Use "Request documents" below and ask the applicant to upload it again. Do not approve without seeing the paper.',
          ),
        );
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setDocError(L('مش قادر أفتح الملف دلوقتي.', 'Could not open that file just now.'));
    } finally {
      setDocBusy(null);
    }
  }

  const load = useCallback(async () => {
    try {
      const data = await api.adminQueue(status);
      setRows(data.queue);
      setSelected((current) => (data.queue.some((row) => row.id === current) ? current : data.queue[0]?.id ?? null));
      setError(null);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : 'Unexpected error');
    }
  }, [status]);

  const loadCars = useCallback(async () => {
    try {
      const data = await api.adminVehicles('PENDING_REVIEW');
      setCars(data.vehicles);
    } catch {
      setCars([]);
    }
  }, []);

  const loadUnits = useCallback(async () => {
    try {
      const data = await api.adminProperties('PENDING_REVIEW');
      setUnits(data.properties);
    } catch {
      setUnits([]);
    }
  }, []);

  useEffect(() => {
    void load();
    void loadCars();
    void loadUnits();
  }, [load, loadCars, loadUnits]);

  async function decideUnit(id: string, decision: 'APPROVE' | 'REJECT') {
    const reason = (unitReasons[id] ?? '').trim();
    if (decision === 'REJECT' && reason.length < 5) {
      setUnitMessage(L('اكتب سبب الرفض الأول (٥ حروف على الأقل).', 'Write the reason first (five characters at least).'));
      return;
    }
    setBusy(true);
    setUnitMessage(null);
    try {
      await api.adminPropertyStatus(id, {
        status: decision === 'APPROVE' ? 'AVAILABLE' : 'SUSPENDED',
        reason:
          decision === 'APPROVE'
            ? 'اتأكدنا من الوحدة ومواصفاتها.'
            : reason,
      });
      setUnitReasons((current) => ({ ...current, [id]: '' }));
      await loadUnits();
      setUnitMessage(
        decision === 'APPROVE'
          ? L('الوحدة بقت متاحة للطلبة.', 'The unit is available to students now.')
          : L('الوحدة اترفضت والسبب هيوصل صاحبها.', 'The unit was refused and the reason goes to its owner.'),
      );
    } catch (caught) {
      setUnitMessage(caught instanceof ApiRequestError ? caught.message : 'Unexpected error');
    } finally {
      setBusy(false);
    }
  }

  async function decideCar(id: string, decision: 'APPROVE' | 'REJECT') {
    setBusy(true);
    setCarMessage(null);
    try {
      await api.adminVehicleDecision(id, {
        decision,
        reason: decision === 'REJECT' ? (carReasons[id] ?? '').trim() : undefined,
      });
      setCarReasons((current) => ({ ...current, [id]: '' }));
      await loadCars();
      setCarMessage(L('تم تسجيل قرار العربية.', 'The car decision is recorded.'));
    } catch (caught) {
      setCarMessage(caught instanceof ApiRequestError ? caught.message : 'Unexpected error');
    } finally {
      setBusy(false);
    }
  }

  const active = rows?.find((row) => row.id === selected) ?? null;

  async function record(answer: 'APPROVE' | 'REJECT' | 'REQUEST_DOCUMENTS') {
    if (!active) return;
    setBusy(true);
    setDecision(answer);
    setMessage(null);
    try {
      await api.adminDecision(active.id, {
        decision: answer,
        /* An approval carries its own reason: the record should say why, and a
           button that needs a sentence nobody wrote reads as broken. */
        reason:
          reason.trim() ||
          (answer === 'APPROVE' ? L('تمت الموافقة بعد مراجعة المستندات.', 'Approved after the documents were reviewed.') : undefined),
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

  /* One shell for the desk: the verification centre used to open inside a
     different layout from the board, so the same admin met two products. */
  return (
    <OpsShell
      eyebrow={L('الإدارة · طنطا', 'Administration · Tanta')}
      title={L('طلبات التوثيق', 'Verification requests')}
      meta={<span>{L('الأقدم الأول. القرار بيسجّل باسمك ووقته.', 'Oldest first. Every decision is recorded with your name and its time.')}</span>}
    >
    <div className="vfy vfy--admin">
      <ReviewQueueBoard />
      {/* The shell draws the heading now; the page used to draw a second one
          under it, so the screen carried the same title twice. */}

      {/* A decided request used to vanish from this screen, so nobody could
          answer "who was rejected, and why" later. The filter keeps the record
          one click away and the pending queue stays the default. */}
      <div className="vfy__segmented vfy__segmented--filter" role="group" aria-label={L('حالة الطلبات', 'Request status')}>
        {(
          [
            ['PENDING_REVIEW', 'مستنية المراجعة', 'Waiting'],
            ['VERIFIED', 'مقبولة', 'Approved'],
            ['REJECTED', 'مرفوضة', 'Rejected'],
          ] as const
        ).map(([value, ar, en]) => (
          <button key={value} type="button" className={status === value ? 'is-active' : ''} onClick={() => setStatus(value)}>
            {L(ar, en)}
          </button>
        ))}
        {/* How many are in the list the desk is looking at right now. */}
        {rows && <span className="vfy__count">{rows.length}</span>}
      </div>

      {error && <p className="vfy__note vfy__note--error">{error}</p>}
      {rows && rows.length === 0 && (
        <p className="vfy__note">
          {status === 'PENDING_REVIEW'
            ? L('مفيش طلبات مستنية المراجعة دلوقتي.', 'Nothing is waiting for review right now.')
            : status === 'VERIFIED'
              ? L('مفيش طلبات مقبولة في السجل.', 'No approved requests yet.')
              : L('مفيش طلبات مرفوضة في السجل.', 'No rejected requests yet.')}
        </p>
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
                    {new Date(row.submittedAt).toLocaleDateString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB')} ·{' '}
                    {row.documents.length} {L('مستند', 'documents')}
                    {row.status === 'REJECTED' && ` · ${L('مرفوض', 'rejected')}`}
                    {row.status === 'VERIFIED' && ` · ${L('مقبول', 'approved')}`}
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
                    <button type="button" className="vfy__docopen" disabled={docBusy === document.id} onClick={() => void openDocument(document.id)}>
                      {docBusy === document.id ? L('بيفتح…', 'Opening…') : L('افتح', 'Open')}
                    </button>
                    {/* The reader's note is advice beside the paper, never a
                        substitute for looking at it. The admin decides. */}
                    {document.aiVerdict && (
                      <p className={`vfy__aicheck vfy__aicheck--${document.aiVerdict.toLowerCase()}`}>
                        <b>
                          {document.aiVerdict === 'CLEAR'
                            ? L('المراجع الآلي: واضح', 'Automated check: clear')
                            : document.aiVerdict === 'UNCLEAR'
                              ? L('المراجع الآلي: الصورة مش واضحة', 'Automated check: not clear')
                              : document.aiVerdict === 'MISMATCH'
                                ? L('المراجع الآلي: بيانات مش مطابقة', 'Automated check: data does not match')
                                : L('المراجع الآلي: تزوير مشتبه', 'Automated check: suspected forgery')}
                        </b>
                        {document.aiReason ? ` — ${document.aiReason}` : ''}
                        {(document.aiProblems ?? []).length > 0 ? ` · ${(document.aiProblems ?? []).join(' · ')}` : ''}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
              {docError && <p className="vfy__docerror" role="status">{docError}</p>}

              {active.status !== 'PENDING_REVIEW' && (
                <div className="vfy__verdict">
                  <p className="vfy__verdict-state">
                    {active.status === 'REJECTED' ? L('الطلب مرفوض', 'The request was rejected') : L('الطلب مقبول', 'The request was approved')}
                    {active.decidedAt ? ` · ${new Date(active.decidedAt).toLocaleDateString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB')}` : ''}
                  </p>
                  {active.decisionReason && <p className="vfy__verdict-reason">{active.decisionReason}</p>}
                </div>
              )}

              {active.status === 'PENDING_REVIEW' && (
              <div className="vfy__decision">
                <p className="vfy__decision-label">{L('القرار', 'Decision')}</p>
                {/* One click decides. The old screen had a row of options that
                    only moved a highlight, and a second button underneath that
                    did the work: the desk clicked "approve" and nothing
                    happened (owner, 22 Dec 2026). */}
                <div className="vfy__segmented" role="group" aria-label={L('القرار', 'Decision')}>
                  <button
                    type="button"
                    data-decision="APPROVE"
                    className="vfy__button"
                    disabled={busy}
                    onClick={() => void record('APPROVE')}
                  >
                    {busy && decision === 'APPROVE' ? L('بنسجّل…', 'Recording…') : L('وافق', 'Approve')}
                  </button>
                  {(
                    [
                      ['REQUEST_DOCUMENTS', 'اطلب مستند', 'Ask for a document'],
                      ['REJECT', 'رفض', 'Reject'],
                    ] as const
                  ).map(([value, ar, en]) => (
                    <button
                      key={value}
                      type="button"
                      data-decision={value}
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
                    <ReasonList options={REASONS.person} onPick={setReason} />
                    <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} />
                  </label>
                )}

                <label className="vfy__field">
                  <span>{L('ملاحظة داخلية (لا تظهر لأحد)', 'Internal note (never shown)')}</span>
                  <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} />
                </label>

                {decision !== 'APPROVE' && (
                  <>
                    <button
                      type="button"
                      className="vfy__button"
                      onClick={decide}
                      disabled={busy || reason.trim().length < 3}
                    >
                      {busy ? L('بنسجّل…', 'Recording…') : L('سجّل القرار', 'Record the decision')}
                    </button>
                    {/* A button that refuses to work and says nothing reads as
                        broken. It says what it is waiting for (owner, 22 Dec 2026). */}
                    {reason.trim().length < 3 && (
                      <p className="vfy__note">{L('اكتب سبب القرار الأول (٣ حروف على الأقل).', 'Write the reason first (at least three characters).')}</p>
                    )}
                  </>
                )}
              </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* A car added after the driver was verified is reviewed on its own: the
          desk approved the man, not the car he bought last week. */}
      <section className="vfy__cars">
        <h2>
          {L('عربيات مستنية المراجعة', 'Cars waiting for review')}
          <span className="vfy__count">{cars === null ? '—' : cars.length}</span>
        </h2>
        {/* The explanation is for the person about to review something. With
            nothing waiting it is three lines of theory taking up the screen. */}
        {cars !== null && cars.length > 0 && (
          <p className="vfy__note">
            {L(
              'عربية جديدة أو متغيّرة على حساب سواق متوثّق بتتشاف هنا قبل ما تنشر رحلة.',
              'A new or changed car on a verified driver account is reviewed here before it can run a trip.',
            )}
          </p>
        )}
        {cars === null && <p className="vfy__note">{L('بنقرا العربيات…', 'Reading the cars…')}</p>}
        {cars !== null && cars.length === 0 && (
          <p className="vfy__note">{L('مفيش عربيات مستنية دلوقتي.', 'No cars are waiting right now.')}</p>
        )}
        {cars !== null && cars.length > 0 && (
          <ul className="vfy__carlist">
            {cars.map((car) => {
              const reason = carReasons[car.id] ?? '';
              return (
                <li className="vfy__car" key={car.id}>
                  <div className="vfy__carmain">
                    <b>
                      {car.make} {car.model}
                      {car.year ? ` · ${car.year}` : ''}
                    </b>
                    <span className="vfy__doclist-meta">
                      {' · '}
                      <bdi>{car.plateNumber}</bdi> · {car.seats} {L('كرسي', 'seats')}
                    </span>
                    <p className="ops__muted">
                      {car.driver.fullName} · {car.driver.phone}
                    </p>
                  </div>
                  <div className="vfy__caracts">
                    <label className="vfy__carlabel">
                      <span>{L('سبب الرفض (لازم لو هترفض)', 'Reason for refusal (needed to refuse)')}</span>
                      <ReasonList
                        options={REASONS.car}
                        onPick={(text) => setCarReasons((current) => ({ ...current, [car.id]: text }))}
                      />
                      <input
                        value={reason}
                        onChange={(event) =>
                          setCarReasons((current) => ({ ...current, [car.id]: event.target.value }))
                        }
                        maxLength={500}
                      />
                    </label>
                    <div className="ops__arow">
                      <button
                        type="button"
                        className="vfy__button"
                        disabled={busy}
                        onClick={() => void decideCar(car.id, 'APPROVE')}
                      >
                        {L('موافقة', 'Approve')}
                      </button>
                      <button
                        type="button"
                        className="ops__act"
                        disabled={busy || reason.trim().length === 0}
                        onClick={() => void decideCar(car.id, 'REJECT')}
                      >
                        {L('رفض', 'Reject')}
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {carMessage && <p className="vfy__note">{carMessage}</p>}
      </section>

      {/* A unit a landlord adds waits for the desk before students see it. */}
      <section className="vfy__cars">
        <h2>
          {L('وحدات مستنية المراجعة', 'Units waiting for review')}
          <span className="vfy__count">{units === null ? '—' : units.length}</span>
        </h2>
        {units !== null && units.length > 0 && (
          <p className="vfy__note">
            {L(
              'الوحدة متظهرش للطلبة غير لما تتقبل من هنا، والرفض لازم يكون بسببه.',
              'A unit stays hidden from students until it is accepted here, and a refusal carries its reason.',
            )}
          </p>
        )}
        {units === null && <p className="vfy__note">{L('بنقرا الوحدات…', 'Reading the units…')}</p>}
        {units !== null && units.length === 0 && (
          <p className="vfy__note">{L('مفيش وحدات مستنية دلوقتي.', 'No units are waiting right now.')}</p>
        )}
        {units !== null && units.length > 0 && (
          <ul className="vfy__carlist">
            {units.map((unit) => {
              const reason = unitReasons[unit.id] ?? '';
              return (
                <li className="vfy__car" key={unit.id}>
                  <div className="vfy__carmain">
                    <b>{unit.title}</b>
                    <span className="vfy__doclist-meta">
                      {' · '}
                      {unit.area} · {unit.rooms} {L('أوض', 'rooms')} · {unit.bathrooms} {L('حمام', 'bath')} ·{' '}
                      {unit.photos} {L('صورة', 'photos')}
                    </span>
                    <p className="ops__muted">
                      {unit.monthlyRent} {L('جنيه في الشهر', 'EGP a month')} · {unit.owner.fullName} ·{' '}
                      {unit.owner.phone}
                    </p>
                  </div>
                  <div className="vfy__caracts">
                    <label className="vfy__carlabel">
                      <span>{L('سبب الرفض (لازم لو هترفض)', 'Reason for refusal (needed to refuse)')}</span>
                      <ReasonList
                        options={REASONS.unit}
                        onPick={(text) => setUnitReasons((current) => ({ ...current, [unit.id]: text }))}
                      />
                      <input
                        value={reason}
                        onChange={(event) =>
                          setUnitReasons((current) => ({ ...current, [unit.id]: event.target.value }))
                        }
                        maxLength={300}
                      />
                    </label>
                    <div className="ops__arow">
                      <button
                        type="button"
                        className="vfy__button"
                        disabled={busy}
                        onClick={() => void decideUnit(unit.id, 'APPROVE')}
                      >
                        {L('موافقة', 'Approve')}
                      </button>
                      <button
                        type="button"
                        className="ops__act"
                        disabled={busy || reason.trim().length < 5}
                        onClick={() => void decideUnit(unit.id, 'REJECT')}
                      >
                        {L('رفض', 'Reject')}
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {unitMessage && <p className="vfy__note">{unitMessage}</p>}
      </section>

      {message && <p className="vfy__note">{message}</p>}
    </div>
    </OpsShell>
  );
}
