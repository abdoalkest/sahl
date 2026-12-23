import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError, type ComplaintRow } from '../../lib/api';
import { OpsShell, OpsSection, OpsEmpty } from '../../components/layout/OpsShell';
import { COMPLAINT, COMPLAINT_CATEGORY, dayLine, today, word } from '../../lib/opsText';
import { countLabel } from '../../lib/plural';

type Category = 'ORDER' | 'RIDE' | 'HOUSING' | 'ACCOUNT' | 'PAYMENT' | 'OTHER';

/**
 * The student's side of a complaint: one form, the reference it produces, and
 * the answer when it comes. The admin's internal note never reaches this page.
 */
export function ComplaintsPage() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [rows, setRows] = useState<ComplaintRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<{ category: Category; targetId: string; description: string }>({
    category: 'ORDER',
    targetId: '',
    description: '',
  });
  /* A complaint that starts on a row of the ledger arrives here with the thing
     it is about already written in: the reference and the place, not an empty
     form the student has to fill from memory (owner, 23 Dec 2026). */
  const [search] = useSearchParams();
  useEffect(() => {
    const category = search.get('category');
    const target = search.get('target');
    const ref = search.get('ref');
    const place = search.get('place');
    if (!category && !target) return;
    setForm((current) => ({
      category: (category as Category) ?? current.category,
      targetId: target ?? current.targetId,
      description:
        current.description ||
        L(
          `الطلب ${ref ?? ''}${place ? ` — ${place}` : ''}. المشكلة: `,
          `Reference ${ref ?? ''}${place ? ` — ${place}` : ''}. What went wrong: `,
        ),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /* A complaint can be spoken. The recording is measured while it happens, sent
     as the file itself, and the API reads the length back from the container. */
  const [recording, setRecording] = useState<'idle' | 'live' | 'ready'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [clip, setClip] = useState<Blob | null>(null);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<BlobPart[]>([]);
  const ticker = useRef<number | null>(null);

  const stopTicker = () => {
    if (ticker.current !== null) {
      window.clearInterval(ticker.current);
      ticker.current = null;
    }
  };

  const startRecording = async () => {
    setVoiceNote(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const media = new MediaRecorder(stream, { mimeType: 'audio/webm' });
      chunks.current = [];
      media.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      media.onstop = () => {
        const blob = new Blob(chunks.current, { type: 'audio/webm' });
        setClip(blob);
        setRecording('ready');
        stream.getTracks().forEach((track) => track.stop());
      };
      recorder.current = media;
      media.start();
      setSeconds(0);
      setRecording('live');
      ticker.current = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    } catch {
      setVoiceNote(L('الميكروفون مش متاح. اكتب الشكوى بدل ما تسجلها.', 'The microphone is not available. Write the complaint instead.'));
    }
  };

  const stopRecording = () => {
    stopTicker();
    recorder.current?.stop();
  };

  useEffect(() => stopTicker, []);

  const load = useCallback(async () => {
    try {
      const data = await api.myComplaints();
      setRows(data.complaints);
      setError(null);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('حصل خطأ', 'Something went wrong'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async () => {
    /* A spoken complaint still needs a line of text beside it, because the desk
       sorts and searches by that line; when the student only recorded, the line
       says so instead of making him type the same thing twice. */
    const description = form.description.trim().length >= 10
      ? form.description.trim()
      : clip
        ? L('شكوى صوتية: التفاصيل في التسجيل.', 'A spoken complaint: the details are in the recording.')
        : '';
    if (description.length < 10) {
      setNote(L('اكتب المشكلة في سطرين على الأقل عشان نقدر نساعد.', 'Describe the problem in at least a couple of lines.'));
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      const created = await api.fileComplaint({
        targetType: form.category === 'RIDE' ? 'TRIP' : form.category === 'HOUSING' ? 'PROPERTY' : form.category === 'ORDER' ? 'OFFER' : 'OTHER',
        targetId: form.targetId.trim() || undefined,
        category: form.category,
        description,
      });
      /* If a recording is waiting, it goes up with the complaint it belongs to. */
      if (clip) {
        try {
          await api.sendComplaintAudio(created.complaint.id, clip, seconds);
          setClip(null);
          setSeconds(0);
          setRecording('idle');
        } catch (caught) {
          setVoiceNote(caught instanceof ApiRequestError ? caught.message : L('التسجيل ما اترفعش.', 'The recording did not upload.'));
        }
      }
      setNote(
        L(
          `اتسجلت شكوتك، رقمها ${created.complaint.reference}. هتشوف الرد هنا وهيجيلك إشعار.`,
          `Filed. Your reference is ${created.complaint.reference}. The answer lands here and arrives as a notification.`,
        ),
      );
      setForm({ ...form, description: '', targetId: '' });
      await load();
    } catch (caught) {
      setNote(caught instanceof ApiRequestError ? caught.message : L('مش قادر أسجل الشكوى دلوقتي.', 'Could not file that complaint.'));
    } finally {
      setBusy(false);
    }
  };

  const open = (rows ?? []).filter((row) => row.status === 'OPEN' || row.status === 'IN_REVIEW');

  return (
    <OpsShell
      eyebrow={L('حسابك · طنطا', 'Your account · Tanta')}
      title={L('الشكاوى والبلاغات', 'Complaints')}
      meta={
        <>
          <span>{today(locale)}</span>
          <span>
            <b>{open.length}</b> {L('شكوى مفتوحة', 'open')}
          </span>
        </>
      }
    >
      <OpsSection
        title={L('افتح شكوى', 'Open a complaint')}
        note={L(
          'اكتب المشكلة ورقم الطلب أو الحجز لو معاك. الشكوى بتوصل للإدارة برقم مرجعي، والرد بيتسجل على نفس الرقم.',
          'Describe what happened and add the order or booking reference if you have it. It reaches the admin with a reference, and the answer is recorded on the same one.',
        )}
      >
        <div className="ops__form">
          <label>
            {L('نوع الشكوى', 'What is it about')}
            <select
              value={form.category}
              onChange={(event) => setForm({ ...form, category: event.target.value as Category })}
            >
              {(Object.keys(COMPLAINT_CATEGORY) as Category[]).map((key) => (
                <option key={key} value={key}>
                  {word(COMPLAINT_CATEGORY, key, locale)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {L('رقم الطلب أو الحجز (اختياري)', 'Order or booking reference (optional)')}
            <input
              value={form.targetId}
              placeholder="SAHL-O-…"
              onChange={(event) => setForm({ ...form, targetId: event.target.value })}
            />
          </label>
          <label className="ops__form-wide">
            {L('المشكلة', 'What happened')}
            <textarea
              rows={3}
              value={form.description}
              placeholder={L('مثال: الأوردر وصل ناقص صنف والمطعم مردش.', 'For example: the order arrived short an item and the restaurant did not answer.')}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </label>
        </div>
        <div className="ops__voice">
          {recording === 'idle' && (
            /* A button that asks for the microphone and then shows an error is
               worse than a button that says it is not ready (owner, 22 Dec 2026).
               The recording itself is kept: it comes back when the desk can
               listen to it. */
            <button
              className="ops__act"
              type="button"
              disabled
              title={L('قريب', 'Coming soon')}
              aria-label={L('تسجيل الشكوى بالصوت — قريب', 'Record the complaint by voice — coming soon')}
            >
              {L('سجّل شكوى بالصوت', 'Record the complaint')} · {L('قريب', 'soon')}
            </button>
          )}
          {recording === 'live' && (
            <>
              <button className="ops__act ops__act--solid" type="button" onClick={stopRecording}>
                {L('وقف التسجيل', 'Stop recording')}
              </button>
              <span className="ops__muted" aria-live="polite">
                {L(`بنسجل… ${seconds} ثانية`, `Recording… ${seconds}s`)}
              </span>
            </>
          )}
          {recording === 'ready' && (
            <>
              <span className="ops__muted">
                {L(`تسجيل جاهز: ${seconds} ثانية`, `Recording ready: ${seconds}s`)}
              </span>
              <button
                className="ops__act"
                type="button"
                onClick={() => {
                  setClip(null);
                  setSeconds(0);
                  setRecording('idle');
                }}
              >
                {L('امسح التسجيل', 'Remove it')}
              </button>
            </>
          )}
          {voiceNote && <span className="ops__error">{voiceNote}</span>}
        </div>
        <div className="ops__formfoot">
          <button className="ops__act ops__act--solid" type="button" disabled={busy} onClick={() => void send()}>
            {busy ? L('بنبعت…', 'Sending…') : L('ابعت الشكوى', 'Send the complaint')}
          </button>
          <span className="ops__muted">
            {L('10 شكاوى في الساعة كحد أقصى.', 'Ten complaints an hour at most.')}
          </span>
        </div>
        {note && <p className="ops__note">{note}</p>}
      </OpsSection>

      {error && <p className="ops__error">{error}</p>}

      <OpsSection
        title={L('شكاويك', 'Your complaints')}
        note={rows && rows.length > 0 ? `${rows.length} ${countLabel(rows.length, { ar: { one: 'شكوى', two: 'شكوتين', few: 'شكاوى', many: 'شكوى' }, en: { one: 'filed', many: 'filed' } }, locale)}` : undefined}
      >
        {rows === null && !error && <p className="ops__state-line">{L('بنجهز الصفحة', 'Reading your complaints')}</p>}
        {rows && rows.length === 0 && (
          <OpsEmpty
            title={L('مفيش شكاوى', 'Nothing filed')}
            note={L('لو حصلت مشكلة في طلب أو حجز، افتح شكوى من الفورم فوق.', 'If an order or a booking went wrong, open one above.')}
          />
        )}
        {rows && rows.length > 0 && (
          <div className="ops__list">
            {rows.map((row) => (
              <article className="ops__row" key={row.id}>
                <p className="ops__rowwhen">{dayLine(row.createdAt, locale)}</p>
                <div>
                  <p className="ops__rowtitle">
                    {row.reference} · {word(COMPLAINT_CATEGORY, row.category, locale)}
                    {row.targetId ? ` · ${row.targetId}` : ''}
                  </p>
                  <p className="ops__rowmeta">{row.description}</p>
                  {row.resolution && (
                    <p className="ops__note">
                      {L('الرد', 'Answer')}: {row.resolution}
                    </p>
                  )}
                </div>
                <div className="ops__rowend">
                  <span
                    className={`ops__pill ${
                      row.status === 'RESOLVED'
                        ? 'ops__pill--ok'
                        : row.status === 'REJECTED' || row.status === 'CLOSED'
                          ? 'ops__pill--quiet'
                          : 'ops__pill--warn'
                    }`}
                  >
                    {word(COMPLAINT, row.status, locale)}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}
      </OpsSection>

      <nav className="ops__backrow" aria-label={L('رجوع', 'Back')}>
        <Link className="ops__act" to="/dashboard/student">
          {L('رجوع ليومك', 'Back to your day')}
        </Link>
      </nav>
    </OpsShell>
  );
}
