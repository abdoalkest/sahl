import { useEffect, useState } from 'react';
import { api, type ProviderComplaint } from '../../lib/api';
import { useLocale } from '../../i18n/LocaleContext';
import { formatLongDay } from '../../lib/format';

/**
 * What students said about this provider's own listings.
 *
 * The provider reads the words and the state; the desk still decides, so there is
 * nothing to press here beyond reading. A complaint about someone else's listing
 * never reaches this list, and the reporter's contact details are not in it
 * (owner decision, 22 Dec 2026).
 */
export function ProviderComplaintsCard() {
  const { locale } = useLocale();
  const ar = locale === 'ar';
  const [items, setItems] = useState<ProviderComplaint[] | null>(null);
  const [counts, setCounts] = useState({ open: 0, resolved: 0 });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void api
      .providerComplaints()
      .then((answer) => {
        if (!live) return;
        setItems(answer.items);
        setCounts(answer.counts);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  const state = (status: string) =>
    status === 'OPEN'
      ? ar ? 'جديدة' : 'New'
      : status === 'IN_REVIEW'
        ? ar ? 'بتتراجع' : 'In review'
        : status === 'RESOLVED'
          ? ar ? 'اتحلت' : 'Resolved'
          : status === 'REJECTED'
            ? ar ? 'مرفوضة' : 'Rejected'
            : ar ? 'مقفولة' : 'Closed';

  return (
    <section className="ops__panel" id="complaints" aria-labelledby="provider-complaints-title">
      <div className="ops__panelhead">
        <h2 id="provider-complaints-title">{ar ? 'شكاوى عن إعلاناتك' : 'Complaints about your listings'}</h2>
        <span className="ops__panelnumb">
          {counts.open} {ar ? 'مفتوحة' : 'open'} · {counts.resolved} {ar ? 'مقفولة' : 'closed'}
        </span>
      </div>
      {failed && <p className="ops__note">{ar ? 'الشكاوى مش راضية تفتح.' : 'Complaints did not load.'}</p>}
      {items && items.length === 0 && (
        <p className="ops__note">
          {ar
            ? 'مفيش شكاوى على إعلاناتك. لو طالب عنده مشكلة، هتظهر هنا بالكلام اللي كتبه.'
            : 'No complaints about your listings. If a student reports a problem, it appears here in their words.'}
        </p>
      )}
      {items && items.length > 0 && (
        <ul className="ops__rows">
          {items.map((row) => (
            <li key={row.id} className="ops__row">
              <div>
                <p className="ops__rowtitle">{row.description}</p>
                <p className="ops__rowwhen">
                  <bdi>{row.reference}</bdi> · {row.about.toLowerCase()} · {formatLongDay(row.createdAt, locale)}
                </p>
                {row.resolution && (
                  <p className="ops__rowwhen">
                    {ar ? 'رد المكتب: ' : 'The desk said: '}
                    {row.resolution}
                  </p>
                )}
              </div>
              <span className="ops__tag">{state(row.status)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
