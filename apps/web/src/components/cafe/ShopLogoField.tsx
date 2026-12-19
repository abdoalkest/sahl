import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError, catalogRequest } from '../../lib/api';
import { Button } from '../ui/primitives';

/**
 * The shop's own face. A logo is what an offer card shows when the offer itself
 * has no photograph, so a shop without a picture of the food is still a shop
 * and not a blank tile.
 */
type Shop = { id: string; name: string; logoUrl: string | null; coverImageUrl: string | null };

export function ShopLogoField() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [shop, setShop] = useState<Shop | null>(null);
  const [logo, setLogo] = useState('');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    catalogRequest<{ restaurant: Shop }>('/provider/restaurant')
      .then((result) => {
        setShop(result.restaurant);
        setLogo(result.restaurant.logoUrl ?? '');
      })
      .catch(() => setError(L('مش قادرين نقرا بيانات المحل.', 'Could not read the shop.')));
  }, [locale]);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await catalogRequest<{ restaurant: Shop }>('/provider/restaurant', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ logoUrl: logo.trim() || null }),
      });
      setShop(result.restaurant);
      setSaved(true);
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
        <h2 className="ops__sectiontitle">{L('لوجو المحل', 'The shop logo')}</h2>
        <p className="ops__sectionnote">
          {L('بيظهر على كارت العرض لما العرض نفسه ما يكونش فيه صورة.', 'It shows on an offer card when the offer has no picture of its own.')}
        </p>
      </div>
      <form className="ops__row" onSubmit={save}>
        <label className="ops__field">
          <span>{L('رابط اللوجو', 'Logo link')}</span>
          <input value={logo} onChange={(event) => setLogo(event.target.value)} dir="ltr" placeholder="https://" />
        </label>
        <Button type="submit" loading={busy}>{L('احفظ اللوجو', 'Save the logo')}</Button>
      </form>
      {shop?.logoUrl && (
        <p className="ops__sectionnote">
          <img src={shop.logoUrl} alt={shop.name} style={{ inlineSize: 56, blockSize: 56, objectFit: 'cover', borderRadius: 8 }} />
        </p>
      )}
      {saved && <p className="ops__notice">{L('اللوجو اتحفظ.', 'The logo is saved.')}</p>}
      {error && <p className="ops__error">{error}</p>}
    </section>
  );
}
