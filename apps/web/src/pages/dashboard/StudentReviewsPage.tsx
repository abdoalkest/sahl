import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { api, type ApiRequestError } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { OpsEmpty, OpsShell, OpsSection } from '../../components/layout/OpsShell';
import { useAuth } from '../../auth/AuthContext';

/**
 * The reviews a student owes and the ones they wrote.
 *
 * A review only opens after a finished booking, and there was nowhere to write
 * one: the rule existed and the screen did not (owner, 25 Dec 2026).
 */
type Waiting = { targetType: string; targetId: string; label: string };
type Written = { id: string; targetType: string; targetId: string; rating: number; comment: string | null; status: string; createdAt: string };

const TYPE_WORDS: Record<string, [string, string]> = {
  TRIP: ['رحلة', 'Ride'],
  RESTAURANT: ['مطعم', 'Restaurant'],
  OFFER: ['عرض', 'Offer'],
  PROPERTY: ['سكن', 'Housing'],
  STUDY_SPOT: ['مكان مذاكرة', 'Study spot'],
};

export function StudentReviewsPage() {
  const { locale } = useLocale();
  const { state: authState } = useAuth();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [waiting, setWaiting] = useState<Waiting[] | null>(null);
  const [written, setWritten] = useState<Written[]>([]);
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = () => {
    api.myReviews()
      .then((answer) => {
        setWaiting(answer.waiting);
        setWritten(answer.written);
      })
      .catch(() => setWaiting([]));
  };

  useEffect(load, []);

  const send = async (item: Waiting) => {
    setBusy(true);
    setNote(null);
    try {
      await api.writeReview(item.targetType, item.targetId, rating, comment.trim() || undefined);
      setOpenFor(null);
      setComment('');
      setRating(5);
      load();
    } catch (error) {
      const message = (error as ApiRequestError)?.message;
      setNote(message ?? L('التقييم ما اتبعتش.', 'The review did not send.'));
    } finally {
      setBusy(false);
    }
  };

  const account = authState.status === 'signedIn' ? authState.me.user : null;

  return (
    <OpsShell
      eyebrow={L('حسابي', 'My account')}
      title={L('تقييماتي', 'My reviews')}
      meta={account ? <span>{account.fullName}</span> : <span />}
      initials={account ? account.fullName.slice(0, 1) : undefined}
    >
      <p className="ops__note">
        <Link className="ops__act" to="/dashboard/student">
          {L('رجوع لحسابي', 'Back to my account')}
        </Link>
      </p>

      <OpsSection
        title={L('مستني تقييمك', 'Waiting for your review')}
        note={L('التقييم بيفتح بعد رحلة أو أوردر أو سكن خلص فعلاً.', 'A review opens after a ride, an order or a stay that actually finished.')}
      >
        {waiting === null && <p className="ops__note">{L('بنقرا اللي مستني…', 'Reading what is waiting…')}</p>}
        {waiting !== null && waiting.length === 0 && (
          <OpsEmpty title={L('مفيش حاجة مستنية تقييم', 'Nothing waiting')} note={L('لما تخلص رحلة أو أوردر، هتلاقيه هنا.', 'When a ride or an order finishes, it shows here.')} />
        )}
        {waiting !== null && waiting.length > 0 && (
          <div className="ops__list">
            {waiting.map((item) => {
              const key = `${item.targetType}:${item.targetId}`;
              const word = TYPE_WORDS[item.targetType] ?? [item.targetType, item.targetType];
              return (
                <article className="ops__row" key={key}>
                  <div>
                    <p className="ops__rowtitle">{item.label}</p>
                    <p className="ops__rowmeta">{locale === 'ar' ? word[0] : word[1]}</p>
                  </div>
                  <div className="ops__rowend">
                    {openFor === key ? (
                      <div className="rvw__form">
                        <div className="rvw__stars" role="group" aria-label={L('النجوم', 'Stars')}>
                          {[1, 2, 3, 4, 5].map((value) => (
                            <button
                              key={value}
                              type="button"
                              className={value <= rating ? 'is-on' : ''}
                              aria-pressed={value <= rating}
                              aria-label={`${value}`}
                              onClick={() => setRating(value)}
                            >
                              ★
                            </button>
                          ))}
                        </div>
                        <input
                          value={comment}
                          onChange={(event) => setComment(event.target.value)}
                          placeholder={L('اكتب رأيك (اختياري)', 'Say what you thought (optional)')}
                          maxLength={600}
                        />
                        <div className="rvw__actions">
                          <button type="button" className="ops__act ops__act--solid" disabled={busy} onClick={() => void send(item)}>
                            {busy ? L('بنبعت…', 'Sending…') : L('ابعت التقييم', 'Send the review')}
                          </button>
                          <button type="button" className="ops__act" onClick={() => setOpenFor(null)}>
                            {L('إلغاء', 'Cancel')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button type="button" className="ops__act ops__act--solid" onClick={() => { setOpenFor(key); setRating(5); setComment(''); }}>
                        {L('قيّم', 'Review')}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {note && <p className="ops__error">{note}</p>}
      </OpsSection>

      <OpsSection title={L('تقييماتك', 'Your reviews')}>
        {waiting !== null && written.length === 0 ? (
          <OpsEmpty title={L('مفيش تقييمات لسه', 'No reviews yet')} />
        ) : (
          <div className="ops__list">
            {written.map((row) => {
              const word = TYPE_WORDS[row.targetType] ?? [row.targetType, row.targetType];
              return (
                <article className="ops__row" key={row.id}>
                  <div>
                    <p className="ops__rowtitle">
                      {locale === 'ar' ? word[0] : word[1]} · <bdi>{'★'.repeat(row.rating)}</bdi>
                    </p>
                    {row.comment && <p className="ops__rowmeta">{row.comment}</p>}
                    <p className="ops__rowmeta">
                      {new Date(row.createdAt).toLocaleDateString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB')}
                      {row.status === 'PENDING' ? ` · ${L('مستني المراجعة', 'waiting for review')}` : ''}
                    </p>
                  </div>
                  <div className="ops__rowend">
                    <b>{formatNumber(row.rating, locale)}/5</b>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </OpsSection>
    </OpsShell>
  );
}
