import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import {
  api,
  ApiRequestError,
  type AdminEscalation,
  type AdminOptionRow,
  type AdminReviewRow,
  type AdminUserRow,
} from '../../lib/api';
import { OpsSection, OpsEmpty } from '../../components/layout/OpsShell';
import { dayLine, word } from '../../lib/opsText';

const KIND: Record<AdminOptionRow['kind'], [string, string]> = {
  CAR: ['عندي عربية', 'Has a car'],
  HOUSING: ['بدوّر على سكن', 'Looking for a flat'],
  PLACE: ['شفت مكان حلو', 'Suggested a place'],
};

const ROLE_LABEL: Record<string, [string, string]> = {
  STUDENT: ['طالب', 'Student'],
  DRIVER: ['سائق', 'Driver'],
  PROPERTY_OWNER: ['صاحب سكن', 'Landlord'],
  RESTAURANT_OWNER: ['صاحب محل', 'Shop owner'],
  ADMIN: ['إدارة', 'Desk'],
};

/** The three choices a student makes, waiting for the desk's answer. */
export function AdminOptionsPanel() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [rows, setRows] = useState<AdminOptionRow[] | null>(null);
  const [answer, setAnswer] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = () =>
    api
      .adminOptions('SUBMITTED')
      .then((result) => setRows(result.requests))
      .catch(() => setRows([]));

  useEffect(() => {
    void load();
  }, []);

  async function decide(row: AdminOptionRow, decision: 'APPROVED' | 'REJECTED') {
    const reason = (answer[row.id] ?? '').trim();
    if (reason.length < 3) {
      setNote(L('اكتب سبب القرار، الطالب هيقراه.', 'Write the reason, the student reads it.'));
      return;
    }
    setBusy(row.id);
    setNote(null);
    try {
      await api.decideOption(row.id, decision, reason);
      setRows((current) => (current ?? []).filter((item) => item.id !== row.id));
    } catch (error) {
      setNote(error instanceof ApiRequestError ? error.message : L('القرار ما اتسجلش.', 'The decision did not save.'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <OpsSection
      title={L('طلبات الطلبة', 'What students asked for')}
      note={rows && rows.length > 0 ? L(`${rows.length} مستنية قرار`, `${rows.length} waiting`) : undefined}
    >
      {note && <p className="ops__note">{note}</p>}
      {rows && rows.length === 0 && (
        <OpsEmpty
          title={L('مفيش طلبات مستنية', 'Nothing waiting')}
          note={L('لما طالب يقول عنده عربية أو بيدوّر على سكن، الطلب بيوصل هنا.', 'When a student says he has a car or is looking for a flat, it lands here.')}
        />
      )}
      {rows && rows.length > 0 && (
        <div className="ops__list">
          {rows.map((row) => (
            <article className="ops__row ops__row--wide" key={row.id}>
              <p className="ops__rowwhen">{dayLine(row.createdAt, locale)}</p>
              <div>
                <p className="ops__rowtitle">{L(KIND[row.kind][0], KIND[row.kind][1])}</p>
                <p className="ops__rowmeta">
                  {row.student.name} · {row.student.email} · {row.student.phone}
                </p>
                <p className="ops__rowmeta">{row.note}</p>
                {row.placeName && (
                  <p className="ops__rowmeta">
                    {row.placeName}
                    {row.area ? ` · ${row.area}` : ''}
                  </p>
                )}
                <div className="ops__answer">
                  <label>
                    {L('سبب القرار (الطالب هيقراه)', 'The reason (the student reads it)')}
                    <textarea
                      rows={2}
                      value={answer[row.id] ?? ''}
                      onChange={(event) => setAnswer({ ...answer, [row.id]: event.target.value })}
                    />
                  </label>
                  <div className="ops__formfoot">
                    <button
                      className="ops__act ops__act--solid"
                      type="button"
                      disabled={busy === row.id}
                      onClick={() => void decide(row, 'APPROVED')}
                    >
                      {L('وافق', 'Approve')}
                    </button>
                    <button className="ops__act" type="button" disabled={busy === row.id} onClick={() => void decide(row, 'REJECTED')}>
                      {L('ارفض', 'Reject')}
                    </button>
                  </div>
                </div>
              </div>
              <div className="ops__rowend">
                <span className="ops__pill ops__pill--warn">{L('مستني', 'Waiting')}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </OpsSection>
  );
}

/** Conversations the assistant handed to a person. */
export function AdminEscalationsPanel() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [rows, setRows] = useState<AdminEscalation[] | null>(null);
  const [reply, setReply] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = () =>
    api
      .adminEscalations()
      .then((result) => setRows(result.conversations))
      .catch(() => setRows([]));

  useEffect(() => {
    void load();
  }, []);

  async function send(row: AdminEscalation, close: boolean) {
    const body = (reply[row.id] ?? '').trim();
    if (body.length < 1) {
      setNote(L('اكتب الرد الأول.', 'Write the answer first.'));
      return;
    }
    setBusy(row.id);
    setNote(null);
    try {
      await api.replyEscalation(row.id, body, close);
      setReply({ ...reply, [row.id]: '' });
      if (close) setRows((current) => (current ?? []).filter((item) => item.id !== row.id));
      else setNote(L('الرد اتبعت، والمحادثة لسه مفتوحة لو محتاج تكمّل.', 'Sent. The conversation stays open if you need to add more.'));
    } catch (error) {
      setNote(error instanceof ApiRequestError ? error.message : L('الرد ما اتبعتش.', 'The reply did not send.'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <OpsSection
      title={L('محادثات محوّلة لإنسان', 'Conversations handed to a person')}
      note={rows && rows.length > 0 ? L(`${rows.length} مستنية ردك`, `${rows.length} waiting on you`) : undefined}
    >
      {note && <p className="ops__note">{note}</p>}
      {rows && rows.length === 0 && (
        <OpsEmpty
          title={L('مفيش محادثة مستنية', 'Nothing waiting')}
          note={L('لما طالب يطلب حد من الفريق، المحادثة بتظهر هنا بآخر رسايلها.', 'When a student asks for a person, the thread appears here with its last messages.')}
        />
      )}
      {rows && rows.length > 0 && (
        <div className="ops__list">
          {rows.map((row) => (
            <article className="ops__row ops__row--wide" key={row.id}>
              <p className="ops__rowwhen">{row.escalatedAt ? dayLine(row.escalatedAt, locale) : ''}</p>
              <div>
                <p className="ops__rowtitle">{row.student?.name ?? L('زائر', 'A visitor')}</p>
                <p className="ops__rowmeta">{row.title ?? L('من غير عنوان', 'No title')}</p>
                <ul className="ops__thread">
                  {row.recent.map((message, index) => (
                    <li key={index} className={message.role === 'USER' ? 'is-them' : 'is-us'}>
                      {message.content}
                    </li>
                  ))}
                </ul>
                <div className="ops__answer">
                  <label>
                    {L('ردك في نفس المحادثة', 'Your answer in the same thread')}
                    <textarea
                      rows={2}
                      value={reply[row.id] ?? ''}
                      onChange={(event) => setReply({ ...reply, [row.id]: event.target.value })}
                    />
                  </label>
                  <div className="ops__formfoot">
                    <button className="ops__act" type="button" disabled={busy === row.id} onClick={() => void send(row, false)}>
                      {L('ابعت', 'Send')}
                    </button>
                    <button className="ops__act ops__act--solid" type="button" disabled={busy === row.id} onClick={() => void send(row, true)}>
                      {L('ابعت واقفلها', 'Send and close')}
                    </button>
                  </div>
                </div>
              </div>
              <div className="ops__rowend">
                <span className="ops__pill ops__pill--warn">{L('مستني', 'Waiting')}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </OpsSection>
  );
}

/** People: find one, stop him, bring him back, change what he is. */
export function AdminUsersPanel() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('');
  const [rows, setRows] = useState<AdminUserRow[] | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const search = async (nextRole = role) => {
    try {
      const result = await api.adminUsers({ q: query.trim() || undefined, role: nextRole || undefined });
      setRows(result.users);
      setNote(null);
    } catch (error) {
      setNote(error instanceof ApiRequestError ? error.message : L('البحث ما اشتغلش.', 'The search did not run.'));
    }
  };

  useEffect(() => {
    void search('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(row: AdminUserRow, action: 'suspend' | 'reactivate') {
    setBusy(row.id);
    setNote(null);
    try {
      if (action === 'suspend') {
        if (reason.trim().length < 5) {
          setNote(L('اكتب سبب الإيقاف، صاحبه هيقراه.', 'Write the reason; the person reads it.'));
          setBusy(null);
          return;
        }
        await api.suspendUser(row.id, reason.trim());
        setReason('');
        setOpenRow(null);
      } else {
        await api.reactivateUser(row.id);
      }
      await search();
    } catch (error) {
      setNote(error instanceof ApiRequestError ? error.message : L('الإجراء ما تمّش.', 'That did not go through.'));
    } finally {
      setBusy(null);
    }
  }

  async function changeRole(row: AdminUserRow, next: string) {
    setBusy(row.id);
    try {
      await api.changeUserRole(row.id, next);
      await search();
    } catch (error) {
      setNote(error instanceof ApiRequestError ? error.message : L('الدور ما اتغيّرش.', 'The role did not change.'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <OpsSection
      title={L('الناس', 'People')}
      note={rows ? L(`${rows.length} حساب`, `${rows.length} accounts`) : undefined}
    >
      <div className="ops__form">
        <label>
          {L('ابحث بالاسم أو الإيميل أو الموبايل', 'Search by name, email or mobile')}
          <input value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <label>
          {L('الدور', 'Role')}
          <select
            value={role}
            onChange={(event) => {
              setRole(event.target.value);
              void search(event.target.value);
            }}
          >
            <option value="">{L('كل الأدوار', 'Every role')}</option>
            {(Object.entries(ROLE_LABEL) as Array<[string, [string, string]]>).map(([key, label]) => (
              <option key={key} value={key}>
                {L(label[0], label[1])}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="ops__formfoot">
        <button className="ops__act" type="button" onClick={() => void search()}>
          {L('دوّر', 'Search')}
        </button>
      </div>
      {note && <p className="ops__note">{note}</p>}
      {rows && rows.length === 0 && <OpsEmpty title={L('مفيش حد بالوصف ده', 'Nobody matches')} note={L('جرّب اسم أو رقم تاني.', 'Try another name or number.')} />}
      {rows && rows.length > 0 && (
        <div className="ops__list">
          {rows.map((row) => (
            <article className="ops__row ops__row--wide" key={row.id}>
              <p className="ops__rowwhen">{dayLine(row.createdAt, locale)}</p>
              <div>
                <p className="ops__rowtitle">{row.name}</p>
                <p className="ops__rowmeta">
                  {row.email} · {row.phone} · {L(ROLE_LABEL[row.role]?.[0] ?? row.role, ROLE_LABEL[row.role]?.[1] ?? row.role)}
                </p>
                {row.suspendedReason && <p className="ops__rowmeta">{L(`موقوف: ${row.suspendedReason}`, `Suspended: ${row.suspendedReason}`)}</p>}
                {openRow === row.id && (
                  <div className="ops__answer">
                    <label>
                      {L('سبب الإيقاف', 'The reason for stopping it')}
                      <textarea rows={2} value={reason} onChange={(event) => setReason(event.target.value)} />
                    </label>
                    <div className="ops__formfoot">
                      <button className="ops__act ops__act--solid" type="button" disabled={busy === row.id} onClick={() => void act(row, 'suspend')}>
                        {L('أوقف الحساب', 'Stop the account')}
                      </button>
                      <button className="ops__act" type="button" onClick={() => setOpenRow(null)}>
                        {L('إلغاء', 'Cancel')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <div className="ops__rowend">
                <span className={`ops__pill ${row.status === 'ACTIVE' ? '' : 'ops__pill--warn'}`}>
                  {row.status === 'ACTIVE' ? L('شغال', 'Active') : L('موقوف', 'Stopped')}
                </span>
                {row.status === 'ACTIVE' ? (
                  <button className="ops__act" type="button" onClick={() => setOpenRow(row.id)}>
                    {L('أوقف', 'Stop')}
                  </button>
                ) : (
                  <button className="ops__act" type="button" disabled={busy === row.id} onClick={() => void act(row, 'reactivate')}>
                    {L('رجّعه', 'Bring back')}
                  </button>
                )}
                <select
                  value={row.role}
                  disabled={busy === row.id}
                  onChange={(event) => void changeRole(row, event.target.value)}
                  aria-label={L('الدور', 'Role')}
                >
                  {(Object.entries(ROLE_LABEL) as Array<[string, [string, string]]>).map(([key, label]) => (
                    <option key={key} value={key}>
                      {L(label[0], label[1])}
                    </option>
                  ))}
                </select>
              </div>
            </article>
          ))}
        </div>
      )}
    </OpsSection>
  );
}

/** Reviews that break the rules: hide one without deleting it. */
export function AdminReviewsPanel() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [rows, setRows] = useState<AdminReviewRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = () =>
    api
      .adminReviews('ALL')
      .then((result) => setRows(result.reviews))
      .catch(() => setRows([]));

  useEffect(() => {
    void load();
  }, []);

  return (
    <OpsSection title={L('التقييمات', 'Reviews')} note={rows ? L(`${rows.length} تقييم`, `${rows.length} reviews`) : undefined}>
      {rows && rows.length === 0 && <OpsEmpty title={L('مفيش تقييمات', 'No reviews yet')} note={L('التقييم بيفتح بعد رحلة أو طلب مكتمل.', 'A review opens after a finished ride or order.')} />}
      {rows && rows.length > 0 && (
        <div className="ops__list">
          {rows.map((row) => (
            <article className="ops__row ops__row--wide" key={row.id}>
              <p className="ops__rowwhen">{dayLine(row.createdAt, locale)}</p>
              <div>
                <p className="ops__rowtitle">
                  {'★'.repeat(row.rating)}
                  <span className="reviews__dim">{'☆'.repeat(5 - row.rating)}</span> · {row.author}
                </p>
                {row.comment && <p className="ops__rowmeta">{row.comment}</p>}
                <p className="ops__rowmeta">
                  {(() => {
                    const TARGETS: Record<string, [string, string]> = {
                      OFFER: ['عرض', 'Offer'],
                      TRIP: ['رحلة', 'Ride'],
                      PROPERTY: ['سكن', 'Housing'],
                      STUDY_SPOT: ['مذاكرة', 'Study spot'],
                      RESTAURANT: ['مطعم', 'Restaurant'],
                    };
                    const label = TARGETS[row.targetType];
                    return label ? L(label[0], label[1]) : row.targetType;
                  })()}
                </p>
              </div>
              <div className="ops__rowend">
                <span className={`ops__pill ${row.status === 'PUBLISHED' ? '' : 'ops__pill--warn'}`}>
                  {row.status === 'PUBLISHED' ? L('منشور', 'Published') : L('مخفي', 'Hidden')}
                </span>
                <button
                  className="ops__act"
                  type="button"
                  disabled={busy === row.id}
                  onClick={async () => {
                    setBusy(row.id);
                    try {
                      await api.setReviewStatus(row.id, row.status === 'PUBLISHED' ? 'HIDDEN' : 'PUBLISHED');
                      await load();
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  {row.status === 'PUBLISHED' ? L('اخفيه', 'Hide') : L('انشره', 'Publish')}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </OpsSection>
  );
}

/**
 * The voice note on a complaint: the desk hears it, and writes down what it says
 * so the record survives the recording.
 */
export function ComplaintRecording({
  complaintId,
  seconds,
  transcript,
  onSaved,
}: {
  complaintId: string;
  seconds: number | null;
  transcript: string | null;
  onSaved: () => void;
}) {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [url, setUrl] = useState<string | null>(null);
  const [text, setText] = useState(transcript ?? '');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [url]);

  async function play() {
    if (url) return;
    try {
      const blob = await api.complaintAudio(complaintId);
      setUrl(URL.createObjectURL(blob));
    } catch {
      setNote(L('التسجيل ما اتقريش.', 'The recording could not be read.'));
    }
  }

  return (
    <div className="ops__recording">
      {url ? (
        <audio controls src={url} className="ops__audio" />
      ) : (
        <button className="ops__act" type="button" onClick={() => void play()}>
          {L(`اسمع التسجيل${seconds ? ` (${seconds} ثانية)` : ''}`, `Play the recording${seconds ? ` (${seconds}s)` : ''}`)}
        </button>
      )}
      <label>
        {L('نص التسجيل (بيكتبه اللي سمعه)', 'What it says (typed by whoever listened)')}
        <textarea rows={2} value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      <div className="ops__formfoot">
        <button
          className="ops__act"
          type="button"
          disabled={busy || text.trim().length === 0}
          onClick={async () => {
            setBusy(true);
            setNote(null);
            try {
              await api.setComplaintTranscript(complaintId, text.trim());
              setNote(L('النص اتسجل.', 'The transcript is saved.'));
              onSaved();
            } catch (error) {
              setNote(error instanceof ApiRequestError ? error.message : L('النص ما اتسجلش.', 'The transcript did not save.'));
            } finally {
              setBusy(false);
            }
          }}
        >
          {L('احفظ النص', 'Save the transcript')}
        </button>
        {note && <span className="ops__muted">{note}</span>}
      </div>
    </div>
  );
}
