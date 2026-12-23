import { useLocale } from '../../i18n/LocaleContext';
import { Button } from '../../components/ui/primitives';
import { ArrowForwardIcon } from '../../components/icons';

/**
 * A route that exists in the information architecture but is not part of this
 * build. It says so plainly instead of showing an empty shell that looks broken.
 */
export function SimplePage({ title, subtitle }: { title: string; subtitle?: string }) {
  const { t } = useLocale();
  return (
    <>
      <div className="page-head">
        <div className="container container--wide">
          <h1 className="page-head__title">{title}</h1>
          {subtitle && <p className="page-head__subtitle">{subtitle}</p>}
        </div>
      </div>
      <div className="page-body">
        <div className="container container--narrow">
          <div className="sahl-empty sahl-empty--compact" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
            <p className="sahl-empty__title">{t('state.notBuiltTitle')}</p>
            <p className="sahl-empty__body">{t('state.notBuiltBody')}</p>
            <div style={{ marginBlockStart: 'var(--space-4)' }}>
              <Button variant="secondary" to="/" trailing={<ArrowForwardIcon size={16} />}>
                {t('state.backHome')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
