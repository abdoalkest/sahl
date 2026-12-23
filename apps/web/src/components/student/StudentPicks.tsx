import { useEffect, useState } from 'react';
import { SafeImage } from '../ui/SafeImage';
import { Link } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError, catalogRequest } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import { placeLabel } from '../../lib/places';

/**
 * What a student can do today, even on an account with nothing in it yet: the
 * offers running now, the next rides, and the study spots nearest campus.
 * It reads the same catalogue the public pages read, so it can never show
 * something the student could not open.
 */

type Item = {
  id: string;
  title: string;
  titleEn?: string | null;
  area?: string | null;
  price?: string | null;
  provider?: string | null;
  images: string[];
  extras: Record<string, string | number | boolean | null>;
};

const GROUPS = [
  { key: 'offers', to: '/offers', label: ['عروض شغالة', 'Offers running'] },
  { key: 'transport', to: '/transport', label: ['رحلات قريبة', 'Rides coming up'] },
  { key: 'study-spots', to: '/study-spots', label: ['مذاكرة قريبة من الجامعة', 'Study spots near campus'] },
] as const;

export function StudentPicks() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [data, setData] = useState<Record<string, Item[]>>({});
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      GROUPS.map((group) =>
        catalogRequest<{ items: Item[] }>(`/public/catalog/${group.key}?locale=${locale}`)
          .then((result) => [group.key, result.items.slice(0, 2)] as const)
          .catch(() => [group.key, []] as const),
      ),
    )
      .then((pairs) => {
        if (!cancelled) {
          setData(Object.fromEntries(pairs));
          setLoaded(true);
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(caught instanceof ApiRequestError ? caught.message : L('مش قادرين نجيب الاقتراحات.', 'Could not load the picks.'));
      });
    return () => {
      cancelled = true;
    };
  }, [locale]);

  const title = (item: Item) => {
    if (item.extras.destination) {
      const from = placeLabel(item.title, locale);
      const to = placeLabel(String(item.extras.destination), locale);
      return `${from} ${locale === 'ar' ? '←' : '→'} ${to}`;
    }
    return locale === 'en' && item.titleEn ? item.titleEn : item.title;
  };

  return (
    <section className="dsh__picks">
      <div className="dsh__pickshead">
        <h2 className="dsh__pickstitle">{L('من ساحة سهل', 'From the SAHL square')}</h2>
        <p className="dsh__picksnote">{L('اللي شغال دلوقتي في طنطا، من غير ما تدور.', 'What is running in Tanta right now, without searching.')}</p>
      </div>
      {error && <p className="dsh__state dsh__state--error">{error}</p>}
      <div className="dsh__pickcols">
        {GROUPS.map((group) => (
          <div className="dsh__pickcol" key={group.key}>
            <p className="dsh__pickcolhead">{L(group.label[0], group.label[1])}</p>
            {(data[group.key] ?? []).map((item) => (
              <Link className="dsh__pick" to={`${group.to}/${item.id}`} key={item.id}>
                {item.images[0] ? (
                  <SafeImage src={item.images[0]} alt="" />
                ) : (
                  <span className={`dsh__pickblank dsh__pickblank--${group.key}`} aria-hidden="true">
                    {group.key === 'transport' ? '↔' : group.key === 'offers' ? '٪' : '✎'}
                  </span>
                )}
                <span className="dsh__pickbody">
                  <span className="dsh__pickname">{title(item)}</span>
                  <span className="dsh__pickmeta">
                    {item.extras.departure
                      ? new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }).format(new Date(String(item.extras.departure)))
                      : item.provider ?? (item.area ? placeLabel(item.area, locale) : '')}
                    {item.price ? ` · ${formatMoney(item.price, locale)}` : ''}
                  </span>
                </span>
              </Link>
            ))}
            {loaded && (data[group.key] ?? []).length === 0 && <p className="dsh__pickempty">{L('مفيش حاجة منشورة دلوقتي.', 'Nothing published right now.')}</p>}
            {!loaded && <p className="dsh__pickempty">{L('بنجهز الاقتراحات…', 'Loading the picks…')}</p>}
            <Link className="dsh__pickmore" to={group.to}>{L('شوف الكل', 'See all')}</Link>
          </div>
        ))}
      </div>
    </section>
  );
}
