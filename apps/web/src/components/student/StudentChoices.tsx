import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError, type StudentOptionRow } from '../../lib/api';
import { formatDay } from '../../lib/format';

/**
 * The three things a student can tell SAHL about himself, and the desk's answer.
 *
 * None of these changes a role on its own: "I have a car", "I am looking for a
 * flat" and "I saw a good place" are requests, and the desk answers each with a
 * reason. The card only ever shows what the student's own account holds.
 */

type Kind = 'CAR' | 'HOUSING' | 'PLACE';

const KINDS: Array<{
  kind: Kind;
  title: [string, string];
  hint: [string, string];
  prompt: [string, string];
  cta: [string, string];
  needsPlace?: boolean;
}> = [
  {
    kind: 'CAR',
    title: ['عندي عربية', 'I have a car'],
    hint: ['توصّل زمايلك وتاخد مقابل؟ قولنا، والإدارة ترد عليك.', 'Drive classmates and get paid? Tell us, and the desk answers.'],
    prompt: ['اكتب لنا نوع العربية ومواعيدك اللي تقدر توصّل فيها.', 'Tell us the car and the hours you can drive.'],
    cta: ['ابعت الطلب', 'Send the request'],
  },
  {
    kind: 'HOUSING',
    title: ['بدوّر على سكن', 'I am looking for a flat'],
    hint: ['مش عارف تسكن فين؟ قولنا ونساعدك تدور.', 'Not sure where to live? Tell us and we help you look.'],
    prompt: ['اكتب المنطقة اللي تفضلها والميزانية في الشهر.', 'Tell us the area you prefer and your monthly budget.'],
    cta: ['ابعت الطلب', 'Send the request'],
  },
  {
    kind: 'PLACE',
    title: ['شفت مكان حلو', 'I saw a good place'],
    hint: ['كافيه أو مكان مذاكرة يستاهل يبقى على سهل.', 'A cafe or a study spot that belongs on SAHL.'],
    prompt: ['اسم المكان وإيه اللي عجبك فيه.', 'The place name and what you liked about it.'],
    cta: ['ابعت الاقتراح', 'Send the suggestion'],
    needsPlace: true,
  },
];

const STATUS: Record<StudentOptionRow['status'], [string, string]> = {
  SUBMITTED: ['مستني رد الإدارة', 'Waiting on the desk'],
  APPROVED: ['اتقبل', 'Approved'],
  REJECTED: ['محتاج تعديل', 'Needs a change'],
};

export function StudentChoices() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [rows, setRows] = useState<StudentOptionRow[] | null>(null);
  const [open, setOpen] = useState<Kind | null>(null);
  const [note, setNote] = useState('');
  const [placeName, setPlaceName] = useState('');
  const [area, setArea] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = () =>
    api
      .myOptions()
      .then((result) => setRows(result.requests))
      .catch(() => setRows([]));

  useEffect(() => {
    void load();
  }, []);

  const openKind = rows?.find((row) => row.status === 'SUBMITTED')?.kind ?? null;

  async function submit(kind: Kind) {
    setError(null);
    setSending(true);
    try {
      await api.askOption({
        kind,
        note: note.trim(),
        ...(kind === 'PLACE' ? { placeName: placeName.trim(), area: area.trim() || undefined } : {}),
      });
      setOpen(null);
      setNote('');
      setPlaceName('');
      setArea('');
      setDone(L('وصلت للإدارة. هنرد عليك هنا.', 'It reached the desk. The answer lands here.'));
      await load();
    } catch (caught) {
      const code = caught instanceof ApiRequestError ? caught.code : '';
      setError(
        code === 'CONFLICT'
          ? L('عندك طلب زي ده مستني رد.', 'You already have one of these waiting.')
          : caught instanceof ApiRequestError
            ? caught.message
            : L('مش عارفين نبعت الطلب دلوقتي.', 'We could not send that just now.'),
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="day__section day__choices" aria-label={L('قولنا عنك', 'Tell us about you')}>
      <h2 className="day__h2">{L('قولنا عنك', 'Tell us about you')}</h2>
      <p className="day__muted">
        {L('الطلب بيتبعت للإدارة، ومحدش بياخد صلاحية جديدة لوحده.', 'A request goes to the desk. Nobody gets a new role on their own.')}
      </p>

      {done && <p className="day__choicedone">{done}</p>}
      {error && <p className="day__state day__state--error">{error}</p>}

      <ul className="day__choicelist">
        {KINDS.map((entry) => {
          const latest = rows?.find((row) => row.kind === entry.kind) ?? null;
          const waiting = latest?.status === 'SUBMITTED';
          return (
            <li className={`day__choice ${latest ? `is-${latest.status.toLowerCase()}` : ''}`} key={entry.kind}>
              <div className="day__choicehead">
                <p className="day__choicetitle">{L(entry.title[0], entry.title[1])}</p>
                {latest && (
                  <span className="day__choicechip">
                    {(STATUS[latest.status] ?? [latest.status, latest.status])[locale === 'ar' ? 0 : 1]}
                  </span>
                )}
              </div>
              <p className="day__choicemeta">
                {latest?.decisionReason
                  ? latest.decisionReason
                  : L(entry.hint[0], entry.hint[1])}
              </p>
              {latest && <p className="day__choicedate">{formatDay(latest.createdAt, locale)}</p>}

              {/* An approval with nowhere to go is a dead end: the desk says
                  "finish your verification" and the card hands over the door. */}
              {latest?.status === 'APPROVED' && entry.kind !== 'PLACE' && (
                <Link
                  className="day__choicego"
                  to={entry.kind === 'HOUSING' ? '/dashboard/property' : '/dashboard/driver'}
                >
                  {entry.kind === 'HOUSING'
                    ? L('افتح لوحة العقارات', 'Open the property area')
                    : L('افتح لوحة السواقة', 'Open the driver area')}
                </Link>
              )}

              {open === entry.kind ? (
                <form
                  className="day__choiceform"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submit(entry.kind);
                  }}
            noValidate
          >
                  {entry.needsPlace && (
                    <div className="day__choicepair">
                      <label className="day__choicelabel">
                        {L('اسم المكان', 'Place name')}
                        <input
                          className="day__choiceinput"
                          value={placeName}
                          onChange={(event) => setPlaceName(event.target.value)}
                          maxLength={120}
                          required
                        />
                      </label>
                      <label className="day__choicelabel">
                        {L('المنطقة', 'Area')}
                        <input
                          className="day__choiceinput"
                          value={area}
                          onChange={(event) => setArea(event.target.value)}
                          maxLength={80}
                        />
                      </label>
                    </div>
                  )}
                  <label className="day__choicelabel">
                    {L(entry.prompt[0], entry.prompt[1])}
                    <textarea
                      className="day__choicetext"
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      minLength={10}
                      maxLength={600}
                      rows={4}
                      required
                    />
                  </label>
                  <div className="day__choiceactions">
                    <button type="submit" className="day__choicesend" disabled={sending || note.trim().length < 10}>
                      {sending ? L('بيبعت…', 'Sending…') : L(entry.cta[0], entry.cta[1])}
                    </button>
                    <button type="button" className="day__choicecancel" onClick={() => setOpen(null)}>
                      {L('إلغاء', 'Cancel')}
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  className="day__choiceopen"
                  disabled={waiting || openKind === entry.kind}
                  onClick={() => {
                    setOpen(entry.kind);
                    setError(null);
                    setDone(null);
                  }}
                >
                  {waiting
                    ? L('مستني رد الإدارة', 'Waiting on the desk')
                    : latest
                      ? L('ابعت طلب تاني', 'Ask again')
                      : L('قولنا', 'Tell us')}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
