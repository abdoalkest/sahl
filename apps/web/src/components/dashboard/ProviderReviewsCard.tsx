import { useEffect, useState } from 'react';
import { api, ApiRequestError } from '../../lib/api';
import { useLocale } from '../../i18n/LocaleContext';
import { OpsEmpty, OpsSection } from '../layout/OpsShell';

/**
 * What people said about my places, and the one thing I can do about it: answer.
 *
 * The answer is written under the review it belongs to, in the same voice the
 * shop speaks everywhere else, and the student hears it as a notification
 * (owner, 23 Dec 2026).
 */
type Row = { id: string; target: string | null; rating: number; comment: string | null; reply: string | null; repliedAt: string | null; author: string; createdAt: string };

export function ProviderReviewsCard() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = () => {
    api
      .providerReviews()
      .then((answer) => setRows(answer.reviews))
      .catch(() => setRows([]));
  };
  useEffect(load, []);

  const send = async (id: string) => {
    setBusy(true);
    setNote(null);
    try {
      await api.replyToReview(id, draft.trim());
      setDraft('');
      setOpenFor(null);
      setNote(L('الرد اتنشر تحت المراجعة.', 'The answer is under the review.'));
      load();
    } catch (error) {
      setNote(error instanceof ApiRequestError ? error.message : L('مش عارف أنشر الرد دلوقتي.', 'Could not post the answer just now.'));
    } finally {
      setBusy(false);
    }
  };

  const unanswered = rows?.filter((row) => !row.reply).length ?? 0;

  return (
    <OpsSection
      title={L('المراجعات', 'Reviews')}
      note={rows === null ? L('بنقرا المراجعات…', 'Reading the reviews…') : unanswered > 0 ? L(`${unanswered} مراجعة مستنية ردك`, `${unanswered} waiting for your answer`) : L('كل مراجعة ليها رد.', 'Every review has an answer.')}
    >
      {rows !== null && rows.length === 0 && (
        <OpsEmpty title={L('مفيش مراجعات لسه', 'No reviews yet')} note={L('أول ما حد يقيّم مكان، هتلاقيه هنا مع ردك.', 'The first review that lands here comes with your answer.')} />
      )}
      {note && <p className="ops__notice" role="status">{note}</p>}
      <div className="ops__list">
        {(rows ?? []).map((row) => (
          <article className="ops__row" key={row.id}>
            <div>
              <p className="ops__rowtitle">
                {row.author} · <span dir="ltr">{'★'.repeat(row.rating)}{'☆'.repeat(5 - row.rating)}</span>
                {row.target && <span className="ops__rowmeta"> · {row.target}</span>}
              </p>
              {row.comment && <p className="ops__rowmeta">{row.comment}</p>}
              {row.reply ? (
                <p className="ops__rowmeta"><b>{L('ردك:', 'Your answer:')}</b> {row.reply}</p>
              ) : openFor === row.id ? (
                <div className="ops__form">
                  <label className="ops__field">
                    <span>{L('ردك على المراجعة', 'Your answer')}</span>
                    <textarea value={draft} onChange={(event) => setDraft(event.target.value)} rows={3} maxLength={600} />
                  </label>
                  <div className="ops__arow">
                    <button type="button" className="ops__act ops__act--solid" disabled={busy || draft.trim().length < 2} onClick={() => void send(row.id)}>
                      {L('انشر الرد', 'Post the answer')}
                    </button>
                    <button type="button" className="ops__act" onClick={() => { setOpenFor(null); setDraft(''); }}>
                      {L('إلغاء', 'Cancel')}
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" className="ops__act" onClick={() => { setOpenFor(row.id); setDraft(''); }}>
                  {L('رد على المراجعة', 'Answer the review')}
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
    </OpsSection>
  );
}
