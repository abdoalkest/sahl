import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { api } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import { StudentBar } from '../../components/layout/StudentBar';

/**
 * Everything the student kept for later, in one place: the flat they liked, the
 * meal they meant to order, the seat they were thinking about.
 */
type Favorite = { id: string; targetType: string; targetId: string; title: string | null; subtitle: string | null; price: string | null; to?: string | null };

const PATHS: Record<string, (id: string) => string> = {
  PROPERTY: (id) => `/housing/${id}`,
  TRIP: (id) => `/transport/${id}`,
  OFFER: (id) => `/offers/${id}`,
  STUDY_SPOT: (id) => `/study-spots/${id}`,
  RESTAURANT: (id) => `/cafes/${id}`,
};

export function SavedPage() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [rows, setRows] = useState<Favorite[] | null>(null);

  useEffect(() => {
    let live = true;
    api
      .favorites()
      .then((answer) => live && setRows(answer.favorites as Favorite[]))
      .catch(() => live && setRows([]));
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="day">
      <StudentBar />
      <main className="day__body">
        <h1 className="ledger__title">{L('المحفوظات', 'Saved')}</h1>
        {rows === null && <p className="ledger__empty">{L('بنقرا المحفوظات…', 'Reading what you saved…')}</p>}
        {rows !== null && rows.length === 0 && (
          <div className="ledger__empty">
            <p>{L('لسه محفظتش حاجة.', 'You have not saved anything yet.')}</p>
            <Link className="ledger__cta" to="/housing">{L('شوف الوحدات', 'Browse the flats')}</Link>
          </div>
        )}
        {rows !== null && rows.length > 0 && (
          <ul className="ledger__list">
            {rows.map((row) => (
              <li key={row.id} className="ledger__row">
                <div className="ledger__main">
                  <p className="ledger__rowtitle">
                    <Link to={PATHS[row.targetType]?.(row.targetId) ?? '/'}>{row.title ?? row.targetId}</Link>
                  </p>
                  <p className="ledger__rowmeta">
                    {row.subtitle ?? ''}
                    {row.price ? ` · ${formatMoney(row.price, locale)}` : ''}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
