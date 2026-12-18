import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SERVICE_CATALOGUE, SERVICE_BY_KEY, type ServiceKey } from '@sahl/shared';
import { useLocale } from '../../i18n/LocaleContext';
import { SERVICE_ICONS, ArrowForwardIcon, CheckIcon, ChevronDownIcon, SearchIcon, SparkleIcon } from '../../components/icons';
import { Badge, Button } from '../../components/ui/primitives';
import { EmptyState, ErrorState, LoadingState, Tabs } from '../../components/ui/patterns';
import { usePublicHome } from './usePublicHome';
import { OfferResultCard, PropertyResultCard, StudySpotResultCard, TripResultCard } from './cards';

export function HomePage() {
  const { t, pick, locale } = useLocale();
  const { state, reload } = usePublicHome();
  const navigate = useNavigate();
  const [scope, setScope] = useState<ServiceKey>('housing');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('housing');

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    const path = SERVICE_BY_KEY[scope].path;
    navigate(params.toString() ? `${path}?${params.toString()}` : path);
  };

  const collections = state.status === 'ready' ? state.data.collections : null;
  const loading = state.status === 'loading';
  const error = state.status === 'error' ? state.error : null;
  const notConfigured = error?.code === 'DATABASE_NOT_CONFIGURED';

  const offerBody = () => {
    if (loading) return <LoadingState label={t('state.loading')} lines={2} />;
    if (error) {
      return (
        <ErrorState
          title={notConfigured ? t('state.notConfiguredTitle') : t('state.errorTitle')}
          body={notConfigured ? t('state.notConfiguredBody') : t('state.errorBody')}
          retryLabel={t('state.retry')}
          onRetry={reload}
        />
      );
    }
    if (!collections || collections.offers.length === 0) {
      return (
        <EmptyState
          tone="accent"
          icon={<SERVICE_ICONS.tag size={26} />}
          title={t('offers.emptyTitle')}
          body={t('offers.emptyBody')}
          action={
            <Button variant="accent" size="sm" to="/join">
              {t('offers.emptyCta')}
            </Button>
          }
        />
      );
    }
    return (
      <div className="offers-panel__list">
        {collections.offers.map((offer) => (
          <OfferResultCard key={offer.id} item={offer} />
        ))}
      </div>
    );
  };

  const tabPanel = () => {
    if (loading) return <LoadingState label={t('state.loading')} />;
    if (error) {
      return (
        <ErrorState
          title={notConfigured ? t('state.notConfiguredTitle') : t('state.errorTitle')}
          body={notConfigured ? t('state.notConfiguredBody') : t('state.errorBody')}
          retryLabel={t('state.retry')}
          onRetry={reload}
        />
      );
    }
    if (!collections) return null;

    if (tab === 'housing') {
      return collections.properties.length > 0 ? (
        <div className="explore__grid">
          {collections.properties.map((item) => (
            <PropertyResultCard key={item.id} item={item} />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<SERVICE_ICONS.home size={26} />}
          title={t('state.emptyDefault')}
          body={t('explore.empty.housing')}
          action={
            <Button variant="secondary" size="sm" to="/housing">
              {t('services.open')}
            </Button>
          }
        />
      );
    }

    if (tab === 'transport') {
      return collections.trips.length > 0 ? (
        <div className="explore__grid">
          {collections.trips.map((item) => (
            <TripResultCard key={item.id} item={item} />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<SERVICE_ICONS.bus size={26} />}
          title={t('state.emptyDefault')}
          body={t('explore.empty.transport')}
          action={
            <Button variant="secondary" size="sm" to="/transport">
              {t('services.open')}
            </Button>
          }
        />
      );
    }

    return collections.studySpots.length > 0 ? (
      <div className="explore__grid">
        {collections.studySpots.map((item) => (
          <StudySpotResultCard key={item.id} item={item} />
        ))}
      </div>
    ) : (
      <EmptyState
        icon={<SERVICE_ICONS.book size={26} />}
        title={t('state.emptyDefault')}
        body={t('explore.empty.study')}
        action={
          <Button variant="secondary" size="sm" to="/study-spots">
            {t('services.open')}
          </Button>
        }
      />
    );
  };

  const counts = {
    housing: collections?.properties.length ?? undefined,
    transport: collections?.trips.length ?? undefined,
    study: collections?.studySpots.length ?? undefined,
  };

  return (
    <>
      {/* ------------------------------- Hero ------------------------------- */}
      <section className="hero">
        <div className="container container--wide hero__inner">
          <div className="hero__copy">
            <span className="hero__badge">
              <span className="hero__badge-dot" aria-hidden="true" />
              {t('brand.city')}
            </span>
            <h1 className="hero__title">
              {locale === 'ar' ? (
                <>
                  حياتك الجامعية <em>أسهل</em>
                </>
              ) : (
                <>
                  Student life, <em>made easier</em>
                </>
              )}
            </h1>
            <p className="hero__subtitle">{t('hero.subtitle')}</p>

            <form className="hero__search" onSubmit={submitSearch} role="search">
              <label className="hero__search-scope">
                <span className="sr-only">{t('hero.searchScope')}</span>
                <select value={scope} onChange={(event) => setScope(event.target.value as ServiceKey)}>
                  {SERVICE_CATALOGUE.map((service) => (
                    <option key={service.key} value={service.key}>
                      {pick(service.label)}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon size={15} />
              </label>
              <label className="hero__search-input" htmlFor="hero-search">
                <span className="sr-only">{t('hero.searchLabel')}</span>
                <input
                  id="hero-search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t('hero.searchPlaceholder')}
                  autoComplete="off"
                  style={{
                    border: 0,
                    background: 'transparent',
                    width: '100%',
                    height: 44,
                    font: 'inherit',
                    outline: 'none',
                  }}
                />
              </label>
              <Button type="submit" size="md" leading={<SearchIcon size={18} />}>
                {t('hero.searchButton')}
              </Button>
            </form>

            <div className="hero__quick">
              <span>{t('hero.quickLabel')}</span>
              {(['housing', 'rides', 'study', 'offers'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  className="hero__chip"
                  onClick={() => {
                    const scopes: Record<typeof key, ServiceKey> = {
                      housing: 'housing',
                      rides: 'transport',
                      study: 'study-spots',
                      offers: 'offers',
                    };
                    setScope(scopes[key]);
                    setQuery(t(`hero.quick.${key}`));
                  }}
                >
                  {t(`hero.quick.${key}`)}
                </button>
              ))}
            </div>

            <p className="hero__note">
              <CheckIcon size={16} />
              {t('hero.note')}
            </p>
          </div>

          <div className="hero__art" aria-hidden="true">
            <div className="hero__art-inner">
              <span className="hero__art-tag">{t('brand.tagline')}</span>
              <div className="hero__art-card">
                <div className="hero__art-card-head">
                  <span className="hero__art-icon" style={{ width: 40, height: 40 }}>
                    <SERVICE_ICONS.home size={20} />
                  </span>
                  <div>
                    <p className="hero__art-card-title">{t('brand.name')}</p>
                    <p className="hero__art-card-sub">{t('brand.city')}</p>
                  </div>
                </div>
                <div className="hero__art-icons">
                  {SERVICE_CATALOGUE.map((service) => {
                    const Icon = SERVICE_ICONS[service.icon];
                    return (
                      <span key={service.key} className="hero__art-icon">
                        <Icon size={20} />
                      </span>
                    );
                  })}
                </div>
                <div className="hero__art-lines">
                  <span className="hero__art-line" />
                  <span className="hero__art-line hero__art-line--short" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ----------------------------- Services ----------------------------- */}
      <section className="section" id="services">
        <div className="container container--wide">
          <div className="section__head">
            <div className="section__head-text">
              <span className="eyebrow">{t('services.eyebrow')}</span>
              <h2 className="section__title">{t('services.title')}</h2>
              <p className="section__subtitle">{t('services.subtitle')}</p>
            </div>
          </div>

          <div className="service-grid">
            {SERVICE_CATALOGUE.map((service) => {
              const Icon = SERVICE_ICONS[service.icon];
              return (
                <article key={service.key} className="service-card">
                  <span className="service-card__icon">
                    <Icon size={26} />
                  </span>
                  <h3 className="service-card__title">{pick(service.label)}</h3>
                  <p className="service-card__body">{pick(service.description)}</p>
                  <a className="service-card__link" href={service.path}>
                    {t('services.open')}
                    <ArrowForwardIcon size={16} />
                  </a>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* ------------------------------ Offers ------------------------------ */}
      <section className="section section--subtle" id="offers">
        <div className="container container--wide">
          <div className="offers-panel">
            <div>
              <span className="eyebrow">{t('offers.eyebrow')}</span>
              <h2 className="section__title">{t('offers.title')}</h2>
              <p className="section__subtitle">{t('offers.subtitle')}</p>
              <div style={{ marginBlockStart: 'var(--space-5)' }}>
                <Button variant="secondary" to="/offers" trailing={<ArrowForwardIcon size={16} />}>
                  {t('offers.viewAll')}
                </Button>
              </div>
            </div>
            <div>{offerBody()}</div>
          </div>
        </div>
      </section>

      {/* ------------------------------ Explore ----------------------------- */}
      <section className="section" id="explore">
        <div className="container container--wide">
          <div className="section__head">
            <div className="section__head-text">
              <span className="eyebrow">{t('explore.eyebrow')}</span>
              <h2 className="section__title">{t('explore.title')}</h2>
              <p className="section__subtitle">{t('explore.subtitle')}</p>
            </div>
          </div>

          <Tabs
            label={t('explore.title')}
            value={tab}
            onChange={setTab}
            items={[
              { id: 'housing', label: t('explore.tab.housing'), count: counts.housing },
              { id: 'transport', label: t('explore.tab.transport'), count: counts.transport },
              { id: 'study', label: t('explore.tab.study'), count: counts.study },
            ]}
          >
            <div className="explore__panel">{tabPanel()}</div>
          </Tabs>
        </div>
      </section>

      {/* ---------------------------- How it works -------------------------- */}
      <section className="section section--subtle">
        <div className="container container--wide">
          <div className="section__head">
            <div className="section__head-text">
              <span className="eyebrow">{t('how.eyebrow')}</span>
              <h2 className="section__title">{t('how.title')}</h2>
            </div>
          </div>
          <div className="steps">
            {([1, 2, 3] as const).map((step) => (
              <div key={step} className="step">
                <span className="step__number">{step}</span>
                <h3 className="step__title">{t(`how.step${step}.title` as const)}</h3>
                <p className="step__body">{t(`how.step${step}.body` as const)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* --------------------------------- AI -------------------------------- */}
      <section className="section">
        <div className="container container--wide">
          <div className="ai-band">
            <div className="ai-band__content">
              <span className="eyebrow">{t('ai.eyebrow')}</span>
              <h2 className="ai-band__title">{t('ai.title')}</h2>
              <p className="ai-band__body">{t('ai.body')}</p>
              <p className="ai-band__quote">{locale === 'ar' ? 'مثال: شقة بغرفتين في حدود ٤٠٠٠ جنيه' : 'Example: a two-room flat within EGP 4,000'}</p>
              <div>
                <Button variant="accent" to="/about" trailing={<SparkleIcon size={16} />}>
                  {t('ai.cta')}
                </Button>
              </div>
            </div>
            <div className="ai-band__rules">
              {(['ai.rule1', 'ai.rule2', 'ai.rule3'] as const).map((rule) => (
                <div key={rule} className="ai-rule">
                  <span className="ai-rule__icon">
                    <CheckIcon size={16} />
                  </span>
                  <span>{t(rule)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* -------------------------------- Join ------------------------------- */}
      <section className="section section--subtle">
        <div className="container container--wide">
          <div className="section__head">
            <div className="section__head-text">
              <span className="eyebrow">{t('join.eyebrow')}</span>
              <h2 className="section__title">{t('join.title')}</h2>
              <p className="section__subtitle">{t('join.body')}</p>
            </div>
          </div>

          <div className="join">
            <article className="join-card join-card--student">
              <Badge tone="success" dot>
                {t('join.studentCta')}
              </Badge>
              <h3 className="join-card__title">{t('dash.title.student')}</h3>
              <p className="join-card__body">{t('hero.note')}</p>
              <div className="join-card__actions">
                <Button to="/register" trailing={<ArrowForwardIcon size={16} />}>
                  {t('nav.register')}
                </Button>
                <Button variant="secondary" to="/login">
                  {t('nav.login')}
                </Button>
              </div>
            </article>

            <article className="join-card join-card--provider">
              <Badge tone="accent" dot>
                {t('join.providerCta')}
              </Badge>
              <h3 className="join-card__title">{t('offers.emptyCta')}</h3>
              <p className="join-card__body">{t('dash.verifiedGate')}</p>
              <div className="join-card__actions">
                <Button variant="accent" to="/join" trailing={<ArrowForwardIcon size={16} />}>
                  {t('join.providerCta')}
                </Button>
              </div>
            </article>
          </div>
        </div>
      </section>
    </>
  );
}
