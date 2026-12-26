import { useEffect, useState } from 'react';
import { SafeImage } from '../../components/ui/SafeImage';
import { useNavigate } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { ApiRequestError, api, catalogRequest } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import { placeLabel } from '../../lib/places';
import { imageProps } from '../../lib/image';
import { localized } from '../../lib/localize';
import { CAFE_FORMS, countLabel } from '../../lib/plural';
import { Button } from '../../components/ui/primitives';
import { CardSkeletons, EmptyState, ErrorState } from '../../components/ui/patterns';

/**
 * The cafes that take a SAHL code. Every card is a real cafe with a real offer:
 * the student takes a seven-day code here, shows it at the counter, and the cafe
 * records one use. It is a demo discount — no money moves — and the page says so.
 */

type Cafe = {
  id: string;
  name: string;
  nameEn: string | null;
  area: string;
  address: string;
  logoUrl: string | null;
  offer: {
    id: string;
    title: string;
    titleEn: string | null;
    discountType: string;
    discountValue: string | null;
    price: string | null;
    originalPrice: string | null;
    terms: string | null;
  } | null;
};

export function CafesPage() {
  const { locale } = useLocale();
  const { state } = useAuth();
  const navigate = useNavigate();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const cafeName = (cafe: Cafe) => localized(cafe.name, cafe.nameEn, locale);
  // An address written only in Arabic stays out of the English interface.
  const addressLine = (cafe: Cafe) => {
    const area = placeLabel(cafe.area, locale);
    const street = cafe.address && (locale === 'ar' || !/[\u0600-\u06FF]/.test(cafe.address)) ? cafe.address : '';
    return [area, street].filter(Boolean).join(' · ');
  };
  const [cafes, setCafes] = useState<Cafe[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [code, setCode] = useState<{ cafeId: string; code: string; expiresAt: string } | null>(null);

  useEffect(() => {
    // boot.js starts this request with the HTML; use its answer if it is there.
    const booted = (window as { __sahlBoot?: { cafes?: Promise<{ cafes: Cafe[] }> } }).__sahlBoot?.cafes;
    if (booted) delete (window as { __sahlBoot?: { cafes?: unknown } }).__sahlBoot!.cafes;
    const request = booted
      ? booted.catch(() => catalogRequest<{ cafes: Cafe[] }>('/public/cafes'))
      : catalogRequest<{ cafes: Cafe[] }>('/public/cafes');
    request
      .then((result) => setCafes(result.cafes))
      .catch((caught: unknown) =>
        setError(caught instanceof ApiRequestError ? caught.message : L('مش قادرين نجيب الكافيهات.', 'Could not load the cafes.')),
      );
  }, [locale]);

  const takeCode = async (cafe: Cafe) => {
    if (!cafe.offer) return;
    if (state.status !== 'signedIn') {
      navigate(`/login?next=${encodeURIComponent('/cafes')}`);
      return;
    }
    setBusy(cafe.id);
    try {
      const result = await catalogRequest<{ code: { code: string; expiresAt: string }; reused: boolean }>('/student/cafe-codes', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ offerId: cafe.offer.id }),
      });
      setCode({ cafeId: cafe.id, code: result.code.code, expiresAt: result.code.expiresAt });
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('الكود ما طلعش.', 'The code did not go through.'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <header className="page-head">
        <div className="container">
          <span className="eyebrow">{L('الطعام والكافيهات', 'Food and cafes')}</span>
          <h1 className="page-head__title">{L('كافيهات بتاخد كود سهل', 'Cafes that take a SAHL code')}</h1>
          <p className="page-head__subtitle">
            {L(
              'خد كود من هنا، قوله على الكاشير، والكافيه يسجّل استخدام واحد. خصم تجريبي — مفيش فلوس بتتحرك.',
              'Take a code here, say it at the counter, and the cafe records one use. Demo discount: no money moves.',
            )}
          </p>
        </div>
      </header>
      <div className="container page-body">
        {!cafes && !error && <CardSkeletons count={6} label={L('بنجهز الكافيهات', 'Loading the cafes')} />}
        {error && <ErrorState title={L('حصلت مشكلة', 'Something went wrong')} body={error} retryLabel={L('جرّب تاني', 'Try again')} />}
        {cafes && cafes.length === 0 && (
          <EmptyState
            title={L('مفيش كافيهات مشتركة لسه', 'No cafes have joined yet')}
            body={L('أول ما كافيه يشترك في نظام الكود هيظهر هنا.', 'The first cafe to join the code system shows up here.')}
          />
        )}
        {cafes && cafes.length > 0 && (
          <>
            <p className="catalog__count">
              {cafes.length === 0 ? countLabel(0, CAFE_FORMS, locale) : (<><b>{cafes.length}</b> {countLabel(cafes.length, CAFE_FORMS, locale)}</>)}
            </p>
            <div className="catalog__cards">
              {cafes.map((cafe) => (
                <article className="catalog__tile result-card" key={cafe.id}>
                  {cafe.logoUrl ? (
                    <img {...imageProps(cafe.logoUrl)} alt={cafeName(cafe)} loading="lazy" decoding="async" className="result-card__media" />
                  ) : null}
                  <div className="result-card__body">
                    <h2 className="result-card__title">{cafeName(cafe)}</h2>
                    <p className="result-card__meta">{addressLine(cafe)}</p>
                    {cafe.offer && (
                      <>
                        <p className="result-card__meta">{locale === 'en' && cafe.offer.titleEn ? cafe.offer.titleEn : cafe.offer.title}</p>
                        <span className="result-card__deal">
                          <span className="result-card__dealchip">
                            {L('خصم تجريبي', 'Demo discount')} {cafe.offer.discountType === 'PERCENTAGE' ? `${Number(cafe.offer.discountValue)}%` : formatMoney(cafe.offer.discountValue, locale)}
                          </span>
                          {cafe.offer.price && (
                            <span className="result-card__studentprice">
                              {cafe.offer.originalPrice && (
                                <s className="result-card__was">
                                  {L('كان', 'was')} {formatMoney(cafe.offer.originalPrice, locale)}
                                </s>
                              )}{' '}
                              {L('دلوقتي', 'now')} {formatMoney(cafe.offer.price, locale)}
                            </span>
                          )}
                        </span>
                        <p className="result-card__meta">{L('الكود صالح 7 أيام، واستخدام واحد بس.', 'The code lasts 7 days and works once.')}</p>
                      </>
                    )}
                    {code && code.cafeId === cafe.id ? (
                      <p className="ops__notice" dir="ltr">
                        {code.code}
                      </p>
                    ) : (
                      <div className="cafe-card__acts">
                        <Button variant="ghost" to={`/contact?place=${cafe.id}`}>
                          {L('كلّم المكان', 'Message the place')}
                        </Button>
                        <Button loading={busy === cafe.id} onClick={() => void takeCode(cafe)}>
                          {state.status === 'signedIn' ? L('خد كود', 'Take a code') : L('سجّل دخول وخد كود', 'Sign in and take a code')}
                        </Button>
                        {state.status !== 'signedIn' && (
                          /* A guest who taps gets sent to sign in and comes back
                             here; the line says so before the tap, so the button
                             never reads as one that does nothing (owner, 22 Dec
                             2026). */
                          <p className="cafe-card__hint">
                            {L('سجّل دخول الأول عشان تاخد كود الخصم.', 'Sign in first to take the discount code.')}
                          </p>
                        )}
                        {state.status === 'signedIn' && cafe.offer && (
                          <button
                            type="button"
                            className="dsh__link"
                            onClick={async () => {
                              setSavedId(cafe.offer!.id);
                              try {
                                await api.saveFavorite('OFFER', cafe.offer!.id);
                              } catch {
                                setError(L('مقدرناش نحفظ العرض.', 'Could not save that offer.'));
                              }
                            }}
                          >
                            {savedId === cafe.offer.id ? L('محفوظ ✓', 'Saved ✓') : L('احفظ العرض', 'Save this offer')}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}
