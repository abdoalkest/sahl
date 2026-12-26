import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { catalogRequest } from '../../lib/api';

/**
 * The counter's screen.
 *
 * A cashier scans the student's card and reads one of three things: the code is
 * good and here is the discount, the code was already used at a date, or the
 * code is not one of ours. Nothing else about the student is shown
 * (owner, 25 Dec 2026).
 */
type Pass = {
  kind?: 'STUDY' | 'CAFE';
  code: string;
  percent: number | null;
  spot: { name: string; nameEn: string | null; area: string } | null;
  holder: string;
  issuedAt: string;
  usedAt: string | null;
  title?: string;
  titleEn?: string | null;
  discountLabel?: string | null;
  expired?: boolean;
};

export function PassCheckPage() {
  const { locale } = useLocale();
  const ar = locale === 'ar';
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const code = (params.get('code') ?? '').trim().toUpperCase();
  /* The cashier types the code the student shows: the page had no box to type
     it in and answered "not one of ours" to everyone who arrived without a
     link (owner, 25 Dec 2026). */
  const [typed, setTyped] = useState('');
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; pass?: Pass | null }>({ status: 'loading' });
  /* The code this answer belongs to. A cashier types the next card without
     reloading the page, and the panel used to keep the previous card's
     "valid" on screen under the new code being typed (deploy review, 25 Dec
     2026). */
  const [resultFor, setResultFor] = useState<string | null>(null);

  useEffect(() => {
    if (!code) {
      setState({ status: 'ready', pass: null });
      setResultFor(null);
      return;
    }
    let alive = true;
    setState({ status: 'loading' });
    catalogRequest<{ valid: boolean; pass: Pass | null }>(`/public/study-passes/${encodeURIComponent(code)}`)
      .then((answer) => {
        if (!alive) return;
        setState({ status: 'ready', pass: answer.pass });
        setResultFor(code);
      })
      .catch(() => {
        if (alive) setState({ status: 'error' });
      });
    return () => {
      alive = false;
    };
  }, [code]);

  return (
    <div className="passcheck">
      <h1>{ar ? 'تحقق من كارت الخصم' : 'Check a discount card'}</h1>
      {state.status === 'loading' && <p>{ar ? 'بنتحقق من الكود…' : 'Checking the code…'}</p>}
      {state.status === 'error' && <p className="passcheck__bad">{ar ? 'مش قادرين نتحقق دلوقتي. جرّب تاني.' : 'Could not check right now. Try again.'}</p>}
      <form
        className="passcheck__form"
        onSubmit={(event) => {
          event.preventDefault();
          const wanted = typed.trim().toUpperCase();
          if (wanted) navigate(`/pass/check?code=${encodeURIComponent(wanted)}`);
        }}
      >
        <label htmlFor="passcheck-code">{ar ? 'كود الكارت' : 'Card code'}</label>
        <div className="passcheck__row">
          <input
            id="passcheck-code"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              /* A result belongs to the code it was checked for; the moment the
                 box holds a different one, the answer goes away. */
              if (event.target.value.trim().toUpperCase() !== code) {
                setResultFor(null);
                setState({ status: 'ready', pass: null });
              }
            }}
            placeholder="A1B2C3"
            autoComplete="off"
            dir="ltr"
            maxLength={24}
          />
          <button type="submit" className="sahl-btn sahl-btn--primary sahl-btn--md">
            {ar ? 'اتحقق' : 'Check'}
          </button>
        </div>
      </form>
      {state.status === 'ready' && !code && (
        <p className="passcheck__hint">{ar ? 'اكتب الكود اللي على كارت الطالب.' : 'Type the code on the student’s card.'}</p>
      )}
      {state.status === 'ready' && code && resultFor === code && !state.pass && (
        <p className="passcheck__bad">{ar ? 'الكود ده مش من سهل.' : 'That code is not one of ours.'}</p>
      )}
      {state.pass && resultFor === code && (
        <div className={`passcheck__card ${state.pass.usedAt ? 'is-used' : 'is-ok'}`}>
          <p className="passcheck__state">
            {state.pass.usedAt
              ? ar ? 'الكود اتستخدم قبل كده' : 'This code was already used'
              : ar ? 'الكود صالح' : 'The code is valid'}
          </p>
          <p className="passcheck__percent">
            {state.pass.percent !== null && state.pass.percent !== undefined
              ? `${state.pass.percent}%`
              : (state.pass.discountLabel ?? '')}
          </p>
          <p className="passcheck__kind">
            {state.pass.kind === 'CAFE'
              ? ar ? 'كود عرض كافيه' : 'Café offer code'
              : ar ? 'كارت خصم مكان مذاكرة' : 'Study-spot discount card'}
            {state.pass.kind === 'CAFE' && (ar ? state.pass.title : state.pass.titleEn || state.pass.title)
              ? ` · ${ar ? state.pass.title : state.pass.titleEn || state.pass.title}`
              : ''}
          </p>
          <p className="passcheck__meta">
            {state.pass.spot ? (ar ? state.pass.spot.name : state.pass.spot.nameEn || state.pass.spot.name) : ''}
            {state.pass.holder ? ` · ${state.pass.holder}` : ''}
          </p>
          <p className="passcheck__code">{state.pass.code}</p>
          {state.pass.usedAt && (
            <p className="passcheck__meta">
              {ar ? 'اتستخدم في ' : 'Used on '}
              {new Date(state.pass.usedAt).toLocaleString(ar ? 'ar-EG-u-nu-latn' : 'en-GB')}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
