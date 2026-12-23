import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError, api, catalogRequest } from '../../lib/api';
import { countLabel } from '../../lib/plural';
import { formatNumber } from '../../lib/format';

type Review = { id: string; rating: number; comment: string | null; author: string; createdAt: string };
type Answer = { reviews: Review[]; average: number | null; count: number };

const TARGET: Record<string, 'OFFER' | 'TRIP' | 'PROPERTY' | 'STUDY_SPOT'> = {
  offers: 'OFFER',
  transport: 'TRIP',
  housing: 'PROPERTY',
  'study-spots': 'STUDY_SPOT',
};

/**
 * What people who actually finished something said about it, and the one form
 * that lets a student who finished it say theirs (audit 9).
 */
export function ReviewsBlock({ service, targetId }: { service: string; targetId: string }) {
  const { locale } = useLocale();
  const { state } = useAuth();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const targetType = TARGET[service];
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [rating, setRating] = useState('5');
  const [comment, setComment] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /* A student sees the form only when he has finished something here: the API
     refuses anything else, and a button that always answers 403 is a trap. */
  const [canReview, setCanReview] = useState<{ canReview: boolean; alreadyReviewed: boolean; rating: number | null } | null>(null);

  useEffect(() => {
    if (!targetType || state.status !== 'signedIn') {
      setCanReview(null);
      return;
    }
    let cancelled = false;
    catalogRequest<{ canReview: boolean; alreadyReviewed: boolean; rating: number | null }>(
      `/me/reviews/eligibility?targetType=${targetType}&targetId=${encodeURIComponent(targetId)}`,
    )
      .then((result) => {
        if (!cancelled) setCanReview(result);
      })
      .catch(() => {
        if (!cancelled) setCanReview({ canReview: false, alreadyReviewed: false, rating: null });
      });
    return () => {
      cancelled = true;
    };
  }, [targetType, targetId, state.status]);

  useEffect(() => {
    if (!targetType) return;
    let cancelled = false;
    catalogRequest<Answer>(`/public/reviews?targetType=${targetType}&targetId=${encodeURIComponent(targetId)}`)
      .then((result) => !cancelled && setAnswer(result))
      .catch(() => !cancelled && setAnswer({ reviews: [], average: null, count: 0 }));
    return () => {
      cancelled = true;
    };
  }, [targetType, targetId]);

  if (!targetType) return null;

  const load = () => {
    if (!targetType) return;
    catalogRequest<Answer>(`/public/reviews?targetType=${targetType}&targetId=${encodeURIComponent(targetId)}`)
      .then(setAnswer)
      .catch(() => setAnswer({ reviews: [], average: null, count: 0 }));
  };

  async function send() {
    if (!targetType) return;
    setBusy(true);
    setNotice(null);
    try {
      await api.writeReview(targetType, targetId, Number(rating), comment.trim() || undefined);
      setComment('');
      setNotice(L('شكراً، تقييمك اتسجل.', 'Thank you, your review is in.'));
      setCanReview({ canReview: false, alreadyReviewed: true, rating: Number(rating) });
      load();
    } catch (error) {
      setNotice(error instanceof ApiRequestError ? error.message : L('التقييم ما اتسجلش.', 'The review did not go through.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="reviews">
      <header className="reviews__head">
        <h2>{L('التقييمات', 'Reviews')}</h2>
        <span className="reviews__avg">
          {answer && answer.count > 0 && answer.average !== null
            ? `${answer.average.toFixed(1)} / 5 · ${`${formatNumber(answer.count, locale)} ${countLabel(answer.count, { ar: { one: 'تقييم', two: 'تقييمين', few: 'تقييمات', many: 'تقييم' }, en: { one: 'review', many: 'reviews' } }, locale)}`}`
            : L('لسه مفيش تقييم', 'No reviews yet')}
        </span>
      </header>

      {answer && answer.reviews.length > 0 && (
        <ul className="reviews__list">
          {answer.reviews.map((review) => (
            <li key={review.id} className="reviews__row">
              <p className="reviews__stars" aria-label={`${review.rating} / 5`}>
                {'★'.repeat(review.rating)}
                {review.rating < 5 && <span className="reviews__dim">{'☆'.repeat(5 - review.rating)}</span>}
              </p>
              {review.comment && <p className="reviews__text">{review.comment}</p>}
              <p className="reviews__meta">
                {review.author} · {new Date(review.createdAt).toLocaleDateString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB')}
              </p>
            </li>
          ))}
        </ul>
      )}

      {canReview?.alreadyReviewed && (
        <p className="reviews__notice">
          {L(
            `انت قيّمت الحاجة دي قبل كده (${canReview.rating ?? 0} من 5).`,
            `You already reviewed this one (${canReview.rating ?? 0} out of 5).`,
          )}
        </p>
      )}

      {canReview?.canReview && (
        <form
          className="reviews__form"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
            noValidate
          >
          <p className="reviews__hint">
            {L(
              'التقييم بيتفتح بعد ما تحجز وتخلص فعلاً — مش قبل كده.',
              'A review opens after you have actually booked and finished, not before.',
            )}
          </p>
          <label className="reviews__field">
            <span>{L('نجومك', 'Your stars')}</span>
            <select value={rating} onChange={(event) => setRating(event.target.value)}>
              {[5, 4, 3, 2, 1].map((value) => (
                <option key={value} value={value}>
                  {'★'.repeat(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="reviews__field reviews__field--wide">
            <span>{L('كلامك (اختياري)', 'Your words (optional)')}</span>
            <textarea value={comment} onChange={(event) => setComment(event.target.value)} rows={3} maxLength={600} />
          </label>
          <button type="submit" className="sahl-btn sahl-btn--primary" disabled={busy}>
            {busy ? L('بيبعت…', 'Sending…') : L('ابعث التقييم', 'Send the review')}
          </button>
        </form>
      )}
      {notice && <p className="reviews__notice">{notice}</p>}
    </section>
  );
}
