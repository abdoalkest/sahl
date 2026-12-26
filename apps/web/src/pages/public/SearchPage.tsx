import { useEffect, useState } from 'react';
import { SafeImage } from '../../components/ui/SafeImage';
import { Link, useSearchParams } from 'react-router-dom';
import { SERVICE_BY_KEY, type CatalogRecord, type ServiceKey } from '@sahl/shared';
import { ArrowForwardIcon, MapPinIcon } from '../../components/icons';
import { formatMoney, formatNumber } from '../../lib/format';
import { countLabel } from '../../lib/plural';
import { placeLabel } from '../../lib/places';
import { api, type SearchAnswer } from '../../lib/api';
import { useLocale } from '../../i18n/LocaleContext';

const UNITS: Record<string, readonly [string, string]> = {
  housing: ['في الشهر', 'per month'],
  transport: ['للمقعد', 'per seat'],
  'study-spots': ['للدخول', 'entry'],
  offers: ['للعرض', 'per offer'],
};

/**
 * One search over the whole site. Each group is the service's own catalogue
 * answer, so what appears here is exactly what that service page would publish.
 */
export function SearchPage() {
  const [params] = useSearchParams();
  const { locale, pick } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const query = (params.get('q') ?? '').trim();
  const [state, setState] = useState<{ status: 'idle' | 'loading' | 'ready' | 'error'; data?: SearchAnswer }>({
    status: query ? 'loading' : 'idle',
  });

  useEffect(() => {
    if (query.length < 2) {
      setState({ status: 'idle' });
      return;
    }
    let cancelled = false;
    setState({ status: 'loading' });
    api
      .search(query, locale)
      .then((data) => {
        if (!cancelled) setState({ status: 'ready', data });
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [query, locale]);

  const total = state.data?.groups.reduce((sum, group) => sum + group.items.length, 0) ?? 0;
  const groups = state.data?.groups.length ?? 0;

  return (
    <>
      <header className="page-head">
        <div className="container">
          <span className="eyebrow">{L('بحث في سهل', 'Search SAHL')}</span>
          <h1 className="page-head__title" data-reveal>
            {query ? L(`نتايج «${query}»`, `Results for “${query}”`) : L('دوّر في كل حاجة', 'Search everything')}
          </h1>
          <p className="page-head__subtitle">
            {state.status === 'ready'
              ? total > 0
                ? L(
                    `${formatNumber(total, locale)} ${countLabel(total, { ar: { one: 'نتيجة', two: 'نتيجة', few: 'نتايج', many: 'نتيجة' }, en: { one: 'result', many: 'results' } }, 'ar')} في ${formatNumber(groups, locale)} ${countLabel(groups, { ar: { one: 'خدمة', two: 'خدمتين', few: 'خدمات', many: 'خدمة' }, en: { one: 'service', many: 'services' } }, 'ar')}`,
                    `${total} ${total === 1 ? 'result' : 'results'} in ${groups} ${groups === 1 ? 'service' : 'services'}`,
                  )
                : L('مفيش نتائج مطابقة', 'No matching results')
              : L('السكن، الرحلات، المذاكرة، والعروض — من نفس بيانات المنصة.', 'Housing, rides, study spots and offers, from the platform’s own data.')}
          </p>
        </div>
      </header>

      <div className="container page-body search-page">
        {state.status === 'idle' && (
          <p className="search__hint">{L('اكتب كلمتين على الأقل عشان نبدأ.', 'Type at least two letters to start.')}</p>
        )}
        {state.status === 'loading' && <p className="search__hint">{L('بندوّر…', 'Searching…')}</p>}
        {state.status === 'error' && (
          <p className="sahl-error" role="alert">
            {L('البحث مش شغال دلوقتي. جرّب تاني بعد شوية.', 'Search is not available right now. Try again in a moment.')}
          </p>
        )}

        {state.status === 'ready' &&
          state.data?.groups.map((group) => {
            const def = SERVICE_BY_KEY[group.service as ServiceKey];
            const unit = UNITS[group.service];
            return (
              <section className="search__group" key={group.service} data-reveal>
                <div className="search__grouphead">
                  <h2>{pick(def.label)}</h2>
                  <Link className="service-card__link" to={def.path}>
                    {L('افتح الخدمة', 'Open service')}
                    <ArrowForwardIcon size={15} />
                  </Link>
                </div>
                <div className="catalog__cards">
                  {group.items.map((item: CatalogRecord) => (
                    <Link
                      key={item.id}
                      to={`${def.path}/${item.id}`}
                      className={`catalog__tile result-card${item.images[0] ? '' : ' result-card--notext'}`}
                    >
                      {item.images[0] ? <SafeImage src={item.images[0]} alt="" className="result-card__media" /> : null}
                      <div className="result-card__body">
                        <h3 className="result-card__title">
                          {group.service === 'transport'
                            ? `${item.title} ${L('إلى', 'to')} ${item.extras.destination ?? ''}`
                            : locale === 'en' && item.titleEn
                              ? item.titleEn
                              : item.title}
                        </h3>
                        {item.area && (
                          <p className="result-card__meta">
                            <MapPinIcon size={15} />
                            {placeLabel(item.area, locale)}
                          </p>
                        )}
                        {item.provider && <p className="result-card__meta">{item.provider}</p>}
                        {item.price && (
                          <span className="result-card__pricerow">
                            <span className="result-card__price">{formatMoney(item.price, locale)}</span>
                            {unit && <span className="result-card__unit">{locale === 'ar' ? unit[0] : unit[1]}</span>}
                          </span>
                        )}
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            );
          })}

        {state.status === 'ready' && total === 0 && (
          <div className="sahl-empty">
            <p className="sahl-empty__title">{L('مفيش نتائج مطابقة', 'No matching results')}</p>
            <p className="sahl-empty__body">
              {L('جرّب كلمة أقصر، أو دوّر باسم المنطقة أو نوع الوحدة.', 'Try a shorter word, or search by district or unit type.')}
            </p>
          </div>
        )}
      </div>
    </>
  );
}
