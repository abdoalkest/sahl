import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError, catalogRequest } from '../../lib/api';
import { Button } from '../ui/primitives';

/**
 * The one number the platform charges a cafe for each successful code. It is a
 * simulation figure: the admin sets it, and every redemption keeps the number
 * it was charged at, so raising it never rewrites an old one.
 */
export function CafeFeeField() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [fee, setFee] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    catalogRequest<{ fee: string }>('/admin/cafe-fee')
      .then((result) => setFee(result.fee))
      .catch(() => setError(L('مش قادرين نقرا الرسم.', 'Could not read the fee.')));
  }, [locale]);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await catalogRequest<{ fee: string }>('/admin/cafe-fee', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fee: fee.trim() }),
      });
      setSaved(result.fee);
      setError(null);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('الحفظ ما تمّش.', 'The save did not go through.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="ops__section">
      <div className="ops__sectionhead">
        <h2 className="ops__sectiontitle">{L('رسم الكافيه لكل كود', 'Cafe fee per code')}</h2>
        <p className="ops__sectionnote">
          {L(
            'محاكاة: الرقم ده بيتسجل على كل استخدام ناجح كتقدير، ومفيش أي تحصيل أو مستحقات حقيقية على الكافيه — المنصة مش بتطالب بيه.',
            'Simulation: this number is recorded per successful redemption as an estimate. No real charge or amount owed is created for the cafe.',
          )}
        </p>
      </div>
      <form className="ops__row" onSubmit={save} noValidate>
        <label className="ops__field">
          <span>{L('الرسم بالجنيه', 'Fee in EGP')}</span>
          <input value={fee} onChange={(event) => setFee(event.target.value)} dir="ltr" inputMode="decimal" required />
        </label>
        <Button type="submit" loading={busy}>
          {L('احفظ الرسم', 'Save the fee')}
        </Button>
      </form>
      {saved && <p className="ops__notice">{L(`الرسم بقى ${saved} جنيه.`, `The fee is now ${saved} EGP.`)}</p>}
      {error && <p className="ops__error">{error}</p>}
    </section>
  );
}
