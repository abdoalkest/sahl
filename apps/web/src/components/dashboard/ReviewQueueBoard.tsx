import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { catalogRequest } from '../../lib/api';
import { useLocale } from '../../i18n/LocaleContext';
import { formatMoney } from '../../lib/format';

/**
 * The desk's day on one screen: who is waiting for a decision, which unit is
 * waiting to go live, which review someone reported, and which refund is still
 * open. Each row carries the action it needs (owner, 23 Dec 2026).
 */
type Queue = {
  verifications: Array<{ id: string; role: string; name: string; email: string; at: string }>;
  properties: Array<{ id: string; title: string; area: string; status: string; owner: string; images: number; at: string }>;
  reviews: Array<{ id: string; targetType: string; targetId: string; rating: number; comment: string | null; status: string; author: string }>;
  refunds: Array<{ id: string; reference: string; kind: string; amount: string; reason: string; at: string }>;
};

export function ReviewQueueBoard() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => {
    catalogRequest<Queue>('/admin/review-queue')
      .then(setQueue)
      .catch(() => setQueue({ verifications: [], properties: [], reviews: [], refunds: [] }));
  };

  useEffect(load, []);

  const hideReview = async (id: string, status: 'HIDDEN' | 'PUBLISHED') => {
    setBusy(true);
    try {
      await catalogRequest(`/admin/reviews/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) });
      setNote(status === 'HIDDEN' ? L('المراجعة اتخفت.', 'The review is hidden.') : L('المراجعة رجعت.', 'The review is back.'));
      load();
    } catch {
      setNote(L('مش عارف أنفّذ ده دلوقتي.', 'Could not do that just now.'));
    } finally {
      setBusy(false);
    }
  };

  const decideRefund = async (id: string, decision: 'APPROVED' | 'REJECTED' | 'PAID') => {
    setBusy(true);
    try {
      await catalogRequest(`/admin/refunds/${id}/decision`, { method: 'POST', body: JSON.stringify({ decision }) });
      setNote(L('قرار الاسترداد اتسجل.', 'The refund decision is recorded.'));
      load();
    } catch {
      setNote(L('مش عارف أسجل القرار.', 'Could not record the decision.'));
    } finally {
      setBusy(false);
    }
  };

  if (!queue) return <p className="ops__state-line">{L('بنقرا الطابور…', 'Reading the queue…')}</p>;
  const total = queue.verifications.length + queue.properties.length + queue.reviews.length + queue.refunds.length;

  return (
    <section className="rqueue" aria-label={L('طابور المراجعة', 'Review queue')}>
      <h2 className="rqueue__title">{L('طابور المراجعة', 'Review queue')} <span className="rqueue__count">{total}</span></h2>
      {note && <p className="rqueue__note" role="status">{note}</p>}

      <div className="rqueue__grid">
        <article className="rqueue__card">
          <h3>{L('مزوّدين مستنيين توثيق', 'Providers waiting')} <b>{queue.verifications.length}</b></h3>
          {queue.verifications.length === 0 ? <p className="rqueue__empty">{L('مفيش حد مستني.', 'Nobody is waiting.')}</p> : (
            <ul>
              {queue.verifications.map((row) => (
                <li key={row.id}><span>{row.name}</span><Link to="/admin/queue">{L('راجع', 'Review')}</Link></li>
              ))}
            </ul>
          )}
        </article>

        <article className="rqueue__card">
          <h3>{L('وحدات مستنية قرار', 'Units waiting for a decision')} <b>{queue.properties.length}</b></h3>
          {queue.properties.length === 0 ? <p className="rqueue__empty">{L('مفيش وحدات مستنية.', 'No units waiting.')}</p> : (
            <ul>
              {queue.properties.map((row) => (
                <li key={row.id}>
                  <span>
                    {row.title} · {row.owner} ·{' '}
                    {row.status === 'DRAFT' ? L('مسودة لسه ما اتبعتتش', 'draft, not submitted') : L('مستنية موافقة', 'waiting for approval')}
                    {' · '}
                    {row.images > 0 ? `${row.images} ${L('صورة', 'photos')}` : L('مفيش صور', 'no photos')}
                  </span>
                  <Link to={`/housing/${row.id}`}>{L('شوف', 'Open')}</Link>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="rqueue__card">
          <h3>{L('مراجعات مبلَّغ عنها', 'Reported reviews')} <b>{queue.reviews.length}</b></h3>
          {queue.reviews.length === 0 ? <p className="rqueue__empty">{L('مفيش مراجعات مبلَّغ عنها.', 'No reported reviews.')}</p> : (
            <ul>
              {queue.reviews.map((row) => (
                <li key={row.id}>
                  <span>{row.author} · {row.rating}★ · {(row.comment ?? '').slice(0, 60)}</span>
                  <button type="button" disabled={busy} onClick={() => void hideReview(row.id, row.status === 'HIDDEN' ? 'PUBLISHED' : 'HIDDEN')}>
                    {row.status === 'HIDDEN' ? L('رجّعها', 'Restore') : L('اخفيها', 'Hide')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="rqueue__card">
          <h3>{L('استردادات مفتوحة', 'Open refunds')} <b>{queue.refunds.length}</b></h3>
          {queue.refunds.length === 0 ? <p className="rqueue__empty">{L('مفيش استردادات مفتوحة.', 'No open refunds.')}</p> : (
            <ul>
              {queue.refunds.map((row) => (
                <li key={row.id}>
                  <span>{row.reference} · {formatMoney(row.amount, locale)}</span>
                  <span className="rqueue__acts">
                    <button type="button" disabled={busy} onClick={() => void decideRefund(row.id, 'APPROVED')}>{L('موافقة', 'Approve')}</button>
                    <button type="button" disabled={busy} onClick={() => void decideRefund(row.id, 'REJECTED')}>{L('رفض', 'Reject')}</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>
    </section>
  );
}
