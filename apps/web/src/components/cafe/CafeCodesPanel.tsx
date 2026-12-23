import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError, catalogRequest } from '../../lib/api';
import { formatDay } from '../../lib/format';
import { Button } from '../ui/primitives';

/**
 * The cafe's codes, for the two people who touch them: the student who takes a
 * code and cancels it, and the cafe that types it in once. It is a simulation:
 * the screen says so, and no money moves.
 */

type Code = {
  id: string;
  code: string;
  status: 'ISSUED' | 'REDEEMED' | 'EXPIRED' | 'CANCELLED';
  issuedAt: string;
  expiresAt: string;
  redeemedAt: string | null;
  feeAmount: string | null;
  feeCurrency: string;
  offer: { id: string; title: string; restaurant: string | null };
};

type CafeOffer = { id: string; title: string; provider?: string | null; kind: string };

const STATUS: Record<Code['status'], [string, string]> = {
  ISSUED: ['شغال', 'Open'],
  REDEEMED: ['اتستخدم', 'Used'],
  EXPIRED: ['انتهى', 'Expired'],
  CANCELLED: ['ملغي', 'Cancelled'],
};

export function CafeCodesPanel({ scope }: { scope: 'student' | 'cafe' }) {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [codes, setCodes] = useState<Code[]>([]);
  const [offers, setOffers] = useState<CafeOffer[]>([]);
  const [total, setTotal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      if (scope === 'student') {
        const mine = await catalogRequest<{ codes: Code[] }>('/student/cafe-codes');
        setCodes(mine.codes);
        const catalog = await catalogRequest<{ items: CafeOffer[] }>(`/public/catalog/offers?locale=${locale}`);
        setOffers(catalog.items.filter((item) => item.kind === 'CAFE'));
      } else {
        const mine = await catalogRequest<{ redemptions: Code[]; totalFee: string }>('/provider/cafe-codes/redeemed');
        setCodes(mine.redemptions);
        setTotal(mine.totalFee);
      }
      setError(null);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('مش قادرين نجيب الأكواد.', 'Could not load the codes.'));
    }
  }, [locale, scope]);

  useEffect(() => {
    void load();
  }, [load]);

  const take = async (offerId: string) => {
    setBusy(true);
    try {
      const result = await catalogRequest<{ code: Code; reused: boolean }>('/student/cafe-codes', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ offerId }),
      });
      setNotice(
        result.reused
          ? L('عندك كود شغال للعرض ده، استخدمه.', 'You already have an open code for this offer.')
          : L(`كودك: ${result.code.code}`, `Your code: ${result.code.code}`),
      );
      await load();
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('الكود ما طلعش.', 'The code did not go through.'));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (id: string) => {
    setBusy(true);
    try {
      await catalogRequest(`/student/cafe-codes/${id}/cancel`, { method: 'POST' });
      await load();
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('الإلغاء ما تمّش.', 'The cancel did not go through.'));
    } finally {
      setBusy(false);
    }
  };

  const redeem = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const result = await catalogRequest<{ code: Code }>('/provider/cafe-codes/redeem', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: String(form.get('code') ?? '').trim() }),
      });
      setNotice(L(`الكود ${result.code.code} اتسجّل استخدام واحد.`, `Code ${result.code.code} recorded one use.`));
      (event.target as HTMLFormElement).reset();
      await load();
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('الكود ما اتسجلش.', 'The code was not recorded.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="ops__section">
      <div className="ops__sectionhead">
        <h2 className="ops__sectiontitle">{scope === 'student' ? L('أكواد الكافيهات', 'Cafe codes') : L('استخدام أكواد الكافيهات', 'Cafe code redemptions')}</h2>
        <p className="ops__sectionnote">
          {L('خصم تجريبي — مفيش فلوس بتتحرك. الكود بيتحسب مرة واحدة بس عند الكافيه.', 'Demo discount: no money moves. A code counts once, at the cafe.')}
        </p>
      </div>

      {scope === 'cafe' && (
        <form className="ops__row" onSubmit={redeem} noValidate>
          <label className="ops__field">
            <span>{L('كود الطالب', 'The student code')}</span>
            <input name="code" dir="ltr" required minLength={4} maxLength={12} placeholder="ABCD2345" />
          </label>
          <Button type="submit" loading={busy}>
            {L('سجّل الاستخدام', 'Record the use')}
          </Button>
        </form>
      )}

      {scope === 'student' && offers.length > 0 && (
        <div className="ops__list">
          {offers.map((offer) => (
            <article className="ops__row" key={offer.id}>
              <div className="ops__rowmain">
                <b>{offer.title}</b>
                <small>{offer.provider ?? '—'}</small>
              </div>
              <Button type="button" variant="secondary" loading={busy} onClick={() => void take(offer.id)}>
                {L('خد كود', 'Take a code')}
              </Button>
            </article>
          ))}
        </div>
      )}

      {notice && <p className="ops__notice">{notice}</p>}
      {error && <p className="ops__error">{error}</p>}

      {codes.length > 0 && (
        <div className="ops__list">
          {codes.map((code) => (
            <article className="ops__row" key={code.id}>
              <div className="ops__rowmain">
                <b dir="ltr">{code.code}</b>
                <small>
                  {code.offer.title}
                  {code.offer.restaurant ? ` · ${code.offer.restaurant}` : ''} · {L(...STATUS[code.status])} ·{' '}
                  {L('لحد', 'until')} {formatDay(code.expiresAt, locale)}
                  {code.feeAmount ? ` · ${code.feeAmount} ${code.feeCurrency}` : ''}
                </small>
              </div>
              {scope === 'student' && code.status === 'ISSUED' && (
                <Button type="button" variant="secondary" loading={busy} onClick={() => void cancel(code.id)}>
                  {L('الغي الكود', 'Cancel the code')}
                </Button>
              )}
            </article>
          ))}
        </div>
      )}

      {scope === 'cafe' && total !== null && (
        <p className="ops__sectionnote">
          {L(
            `إجمالي تقديري للمحاكاة: ${total} جنيه. ده مش إيراد ولا مبلغ محصّل من الكافيه — الأكواد بتتسجل بس، ومفيش فلوس بتتحرك.`,
            `Estimated simulation total: ${total} EGP. This is not revenue and nothing was collected from the cafe — codes are only recorded, and no money moves.`,
          )}
        </p>
      )}
    </section>
  );
}
