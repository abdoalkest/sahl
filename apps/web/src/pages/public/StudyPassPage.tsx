import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { useAuth } from '../../auth/AuthContext';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import { Button } from '../../components/ui/primitives';
import { ErrorState, LoadingState } from '../../components/ui/patterns';

/**
 * The discount card for a study place.
 *
 * No booking, no seat, no reservation: the student shows this card when they sit
 * down and the counter scans the code when they pay. It is drawn to be
 * screenshotted, so it carries the name, the discount, the code and a QR of the
 * code, and nothing else (owner, 25 Dec 2026).
 */
type Pass = {
  code: string;
  percent: number;
  createdAt: string;
  spot: { id: string; name: string; nameEn: string | null; area: string; price: string | null };
};

export function StudyPassPage() {
  const { id } = useParams();
  const { locale } = useLocale();
  const ar = locale === 'ar';
  const { state } = useAuth();
  const [pass, setPass] = useState<Pass | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!id) return;
    if (state.status === 'loading') return;
    if (state.status !== 'signedIn') {
      setFailure(ar ? 'سجّل دخولك الأول عشان تطلع كارت الخصم.' : 'Sign in first to get the discount card.');
      return;
    }
    let alive = true;
    api
      .studyPass(id)
      .then((answer) => alive && setPass(answer.pass))
      .catch((error: unknown) =>
        alive && setFailure(error instanceof ApiRequestError ? error.message : ar ? 'الكارت مطلعش.' : 'The card did not load.'),
      );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, state.status, ar]);

  useEffect(() => {
    if (!pass) return;
    /* The QR opens the counter's screen, not the place's page: the cashier
       scans it and reads «الكود صالح» or «اتستخدم قبل كده» without typing
       anything (owner, 25 Dec 2026). */
    const origin = typeof window === 'undefined' ? 'https://sahl-ashen.vercel.app' : window.location.origin;
    const payload = `${origin}/pass/check?code=${encodeURIComponent(pass.code)}`;
    QRCode.toDataURL(payload, { margin: 1, width: 320, errorCorrectionLevel: 'M' })
      .then(setQr)
      .catch(() => setQr(null));
  }, [pass]);

  const price = pass?.spot.price ?? null;
  const after = price ? (Number(price) * (1 - (pass?.percent ?? 0) / 100)).toFixed(2) : null;

  return (
    <div className="container page-body pass-page">
        {!pass && !failure && <LoadingState label={ar ? 'بنطلع الكارت…' : 'Making your card…'} />}
        {failure && (
          <ErrorState
            title={ar ? 'الكارت مش جاهز' : 'The card is not ready'}
            body={failure}
            retryLabel={ar ? 'جرّب تاني' : 'Try again'}
            onRetry={() => window.location.reload()}
          />
        )}
        {pass && (
          <>
            <div className="pass-card" id="pass-card">
              <p className="pass-card__brand">سهل · SAHL</p>
              <p className="pass-card__kind">{ar ? 'كارت خصم طالب' : 'Student discount card'}</p>
              <h1 className="pass-card__title">{ar ? pass.spot.name : pass.spot.nameEn || pass.spot.name}</h1>
              <p className="pass-card__area">{pass.spot.area}</p>
              <p className="pass-card__percent">{pass.percent}%</p>
              <p className="pass-card__off">{ar ? 'خصم على الحساب عند المحاسبة' : 'off your bill at the counter'}</p>
              {price && (
                <p className="pass-card__price">
                  {ar ? 'من' : 'from'} {formatMoney(price, locale)}
                  {after ? ` · ${ar ? 'بتخصم' : 'you pay'} ${formatMoney(after, locale)}` : ''}
                </p>
              )}
              <div className="pass-card__code">
                <span dir="ltr">{pass.code}</span>
              </div>
              {qr && <img className="pass-card__qr" src={qr} alt={ar ? 'كود الكارت' : 'Card code'} width={180} height={180} />}
              <p className="pass-card__foot">
                {ar
                  ? 'وريهم الكارت عند المحاسبة، أو خليهم يمسحوا الكود. مفيش حجز ومفيش مقعد محفوظ.'
                  : 'Show this at the counter, or let them scan the code. No booking and no seat is held.'}
              </p>
              <canvas ref={canvas} hidden />
            </div>
            <div className="pass-actions">
              <Button variant="secondary" onClick={() => window.print()}>{ar ? 'اطبعه أو احفظه PDF' : 'Print or save as PDF'}</Button>
              <Link className="pass-actions__back" to={`/study-spots/${pass.spot.id}`}>
                {ar ? 'ارجع للمكان' : 'Back to the place'}
              </Link>
            </div>
          </>
        )}
    </div>
  );
}
