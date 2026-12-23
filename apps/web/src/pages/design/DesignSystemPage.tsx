import { useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  IconButton,
  Input,
  Select,
  Skeleton,
  Spinner,
  StatusBadge,
  Textarea,
} from '../../components/ui/primitives';
import {
  DataTable,
  EmptyState,
  ErrorState,
  LoadingState,
  Modal,
  Tabs,
} from '../../components/ui/patterns';
import {
  ArrowForwardIcon,
  BellIcon,
  SearchIcon,
  SparkleIcon,
} from '../../components/icons';
import { LanguageToggle } from '../../components/layout/Shell';

const COLOUR_GROUPS: Array<{ title: string; tokens: Array<{ name: string; value: string }> }> = [
  {
    title: 'Green — primary',
    tokens: [
      { name: 'green-950', value: 'var(--green-950)' },
      { name: 'green-900', value: 'var(--green-900)' },
      { name: 'green-800', value: 'var(--green-800)' },
      { name: 'green-700', value: 'var(--green-700)' },
      { name: 'green-600 · primary', value: 'var(--green-600)' },
      { name: 'green-500', value: 'var(--green-500)' },
      { name: 'green-300', value: 'var(--green-300)' },
      { name: 'green-100', value: 'var(--green-100)' },
      { name: 'green-50', value: 'var(--green-50)' },
    ],
  },
  {
    title: 'Orange — accent',
    tokens: [
      { name: 'orange-800', value: 'var(--orange-800)' },
      { name: 'orange-700', value: 'var(--orange-700)' },
      { name: 'orange-600', value: 'var(--orange-600)' },
      { name: 'orange-500 · accent', value: 'var(--orange-500)' },
      { name: 'orange-300', value: 'var(--orange-300)' },
      { name: 'orange-100', value: 'var(--orange-100)' },
      { name: 'orange-50', value: 'var(--orange-50)' },
    ],
  },
  {
    title: 'Neutral — ink',
    tokens: [
      { name: 'ink-950', value: 'var(--ink-950)' },
      { name: 'ink-900 · text', value: 'var(--ink-900)' },
      { name: 'ink-700', value: 'var(--ink-700)' },
      { name: 'ink-500', value: 'var(--ink-500)' },
      { name: 'ink-300', value: 'var(--ink-300)' },
      { name: 'ink-100 · border', value: 'var(--ink-100)' },
      { name: 'ink-50 · surface', value: 'var(--ink-50)' },
    ],
  },
  {
    title: 'Status',
    tokens: [
      { name: 'success', value: 'var(--color-success)' },
      { name: 'warning', value: 'var(--color-warning)' },
      { name: 'danger', value: 'var(--color-danger)' },
      { name: 'info', value: 'var(--color-info)' },
      { name: 'accent', value: 'var(--color-accent)' },
      { name: 'focus ring', value: 'var(--color-focus-ring)' },
    ],
  },
];

const TYPE_ROWS = [
  { token: 'text-display', size: 'var(--text-display)', weight: 'var(--weight-bold)' },
  { token: 'text-h1', size: 'var(--text-h1)', weight: 'var(--weight-semibold)' },
  { token: 'text-h2', size: 'var(--text-h2)', weight: 'var(--weight-semibold)' },
  { token: 'text-h3', size: 'var(--text-h3)', weight: 'var(--weight-semibold)' },
  { token: 'text-h4', size: 'var(--text-h4)', weight: 'var(--weight-semibold)' },
  { token: 'text-body-lg', size: 'var(--text-body-lg)', weight: 'var(--weight-regular)' },
  { token: 'text-body', size: 'var(--text-body)', weight: 'var(--weight-regular)' },
  { token: 'text-sm', size: 'var(--text-sm)', weight: 'var(--weight-regular)' },
  { token: 'text-xs', size: 'var(--text-xs)', weight: 'var(--weight-medium)' },
  { token: 'text-2xs', size: 'var(--text-2xs)', weight: 'var(--weight-medium)' },
];

const SPACING = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24];
const RADII = ['xs', 'sm', 'md', 'lg', 'xl', '2xl', 'pill'];

type SpecimenRow = { id: string; a: string; b: string; c: string };

export function DesignSystemPage() {
  const { t, locale } = useLocale();
  const [tab, setTab] = useState('one');
  const [modalOpen, setModalOpen] = useState(false);

  const specimenRows: SpecimenRow[] = [
    { id: '1', a: '—', b: '—', c: '—' },
    { id: '2', a: '—', b: '—', c: '—' },
  ];

  return (
    <div className="ds-page">
      <div className="container container--wide">
        <header className="section__head">
          <div className="section__head-text">
            <span className="eyebrow">Design system</span>
            <h1 className="section__title">{t('design.title')}</h1>
            <p className="section__subtitle">{t('design.subtitle')}</p>
          </div>
          <div className="ds-row">
            <span className="ds-block__label">{t('design.direction')}</span>
            <LanguageToggle />
          </div>
        </header>

        {/* Colour */}
        <section className="ds-section">
          <div className="ds-section__head">
            <h2>Colour</h2>
            <p className="ds-note">
              White ground, green primary, orange accent. Every value below is a token in
              <code> styles/tokens.css</code>; no component hard-codes a hex.
            </p>
          </div>
          {COLOUR_GROUPS.map((group) => (
            <div key={group.title} style={{ marginBlockEnd: 'var(--space-6)' }}>
              <p className="ds-block__label" style={{ marginBlockEnd: 'var(--space-3)' }}>
                {group.title}
              </p>
              <div className="ds-swatches">
                {group.tokens.map((token) => (
                  <div key={token.name} className="ds-swatch">
                    <div className="ds-swatch__chip" style={{ background: token.value }} />
                    <div className="ds-swatch__meta">
                      <span className="ds-swatch__name">{token.name}</span>
                      <span>{token.value}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </section>

        {/* Type */}
        <section className="ds-section">
          <div className="ds-section__head">
            <h2>Typography</h2>
            <p className="ds-note">
              IBM Plex Sans Arabic for Arabic, Inter for Latin. Arabic leads in Arabic and Latin
              leads in English; both are bundled with the app, not loaded from a CDN.
            </p>
          </div>
          <div>
            {TYPE_ROWS.map((row) => (
              <div key={row.token} className="ds-type-row">
                <span
                  className="ds-type-row__sample"
                  style={{ fontSize: row.size, fontWeight: row.weight }}
                >
                  {locale === 'ar' ? 'حياتك الجامعية أسهل' : 'Student life, made easier'}
                </span>
                <span className="ds-type-row__token">{row.token}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Space */}
        <section className="ds-section">
          <div className="ds-section__head">
            <h2>Spacing</h2>
            <p className="ds-note">A 4px base scale. Layout gaps use the same steps.</p>
          </div>
          <div className="ds-bars">
            {SPACING.map((step) => (
              <div key={step} className="ds-bar">
                <span style={{ width: 64 }}>space-{step}</span>
                <span
                  className="ds-bar__fill"
                  style={{ width: `calc(var(--space-${step}) * 3)` }}
                />
              </div>
            ))}
          </div>
        </section>

        {/* Radius and elevation */}
        <section className="ds-section">
          <div className="ds-section__head">
            <h2>Radius and elevation</h2>
            <p className="ds-note">Soft radii; shadows tinted with the ink colour, never pure black.</p>
          </div>
          <div className="ds-grid-2">
            <div className="ds-block">
              <p className="ds-block__label">Radius</p>
              <div className="ds-radii">
                {RADII.map((radius) => (
                  <div key={radius} className="ds-radius" style={{ borderRadius: `var(--radius-${radius})` }}>
                    {radius}
                  </div>
                ))}
              </div>
            </div>
            <div className="ds-block">
              <p className="ds-block__label">Elevation</p>
              <div className="ds-shadows">
                {['xs', 'sm', 'md', 'lg', 'xl'].map((level) => (
                  <div key={level} className="ds-shadow" style={{ boxShadow: `var(--shadow-${level})` }}>
                    {level}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Motion */}
        <section className="ds-section">
          <div className="ds-section__head">
            <h2>Motion</h2>
            <p className="ds-note">
              Short, eased transitions. Reduced-motion collapses every duration to 1ms in one place.
            </p>
          </div>
          <div className="ds-row">
            {[
              ['duration-fast', '140ms'],
              ['duration-base', '220ms'],
              ['duration-slow', '360ms'],
              ['ease-standard', 'cubic-bezier(.2,.8,.2,1)'],
              ['ease-out', 'cubic-bezier(.16,1,.3,1)'],
            ].map(([token, value]) => (
              <div key={token} className="ds-block" style={{ padding: 'var(--space-4)' }}>
                <p className="ds-block__label">{token}</p>
                <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>{value}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Buttons */}
        <section className="ds-section">
          <div className="ds-section__head">
            <h2>Buttons</h2>
            <p className="ds-note">Five variants, three sizes, a loading state and an icon slot that flips with direction.</p>
          </div>
          <div className="ds-grid-2">
            <div className="ds-block">
              <p className="ds-block__label">Variants</p>
              <div className="ds-row">
                <Button>Primary</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="accent">Accent</Button>
                <Button variant="danger">Danger</Button>
              </div>
              <p className="ds-block__label">Sizes</p>
              <div className="ds-row">
                <Button size="sm">Small</Button>
                <Button size="md">Medium</Button>
                <Button size="lg">Large</Button>
              </div>
            </div>
            <div className="ds-block">
              <p className="ds-block__label">States</p>
              <div className="ds-row">
                <Button loading>Loading</Button>
                <Button disabled>Disabled</Button>
                <Button variant="secondary" trailing={<ArrowForwardIcon size={16} />}>
                  With trailing icon
                </Button>
                <IconButton label="Notifications">
                  <BellIcon />
                </IconButton>
              </div>
              <p className="ds-block__label">Block</p>
              <Button block leading={<SparkleIcon size={16} />}>
                Full width
              </Button>
            </div>
          </div>
        </section>

        {/* Fields */}
        <section className="ds-section">
          <div className="ds-section__head">
            <h2>Inputs</h2>
            <p className="ds-note">Labels, hints, errors and affixes. The leading icon sits on the reading side in both directions.</p>
          </div>
          <div className="ds-grid-2">
            <div className="ds-block">
              <Input label="Default" placeholder={locale === 'ar' ? 'اكتب هنا' : 'Type here'} />
              <Input
                label="With leading icon"
                placeholder={locale === 'ar' ? 'ابحث' : 'Search'}
                leading={<SearchIcon size={18} />}
              />
              <Input label="With error" defaultValue="—" error="Required field" />
            </div>
            <div className="ds-block">
              <Select label="Select" defaultValue="a">
                <option value="a">{locale === 'ar' ? 'الخيار الأول' : 'First option'}</option>
                <option value="b">{locale === 'ar' ? 'الخيار الثاني' : 'Second option'}</option>
              </Select>
              <Textarea label="Textarea" placeholder={locale === 'ar' ? 'تفاصيل إضافية' : 'More detail'} />
              <Checkbox label={locale === 'ar' ? 'أوافق على الشروط' : 'I agree to the terms'} />
            </div>
          </div>
        </section>

        {/* Badges */}
        <section className="ds-section">
          <div className="ds-section__head">
            <h2>Badges and status</h2>
            <p className="ds-note">A status keeps the same tone in both languages; only the label changes.</p>
          </div>
          <div className="ds-block">
            <div className="ds-row">
              <Badge tone="neutral">Neutral</Badge>
              <Badge tone="info" dot>Info</Badge>
              <Badge tone="success" dot>Success</Badge>
              <Badge tone="warning" dot>Warning</Badge>
              <Badge tone="danger" dot>Danger</Badge>
              <Badge tone="accent" dot>Accent</Badge>
            </div>
            <div className="ds-row">
              <StatusBadge status="VERIFIED" label={locale === 'ar' ? 'موثّق' : 'Verified'} />
              <StatusBadge status="PENDING_REVIEW" label={locale === 'ar' ? 'بانتظار المراجعة' : 'Pending review'} />
              <StatusBadge status="ADDITIONAL_DOCUMENTS_REQUIRED" label={locale === 'ar' ? 'مطلوب مستندات' : 'Documents required'} />
              <StatusBadge status="REJECTED" label={locale === 'ar' ? 'مرفوض' : 'Rejected'} />
            </div>
          </div>
        </section>

        {/* Cards */}
        <section className="ds-section">
          <div className="ds-section__head">
            <h2>Cards</h2>
            <p className="ds-note">Three tones: default surface, sunken, and a tinted card for accent or primary context.</p>
          </div>
          <div className="ds-grid-2">
            <Card>
              <h3 style={{ fontSize: 'var(--text-h4)' }}>Default card</h3>
              <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
                White surface, one-pixel border, small shadow.
              </p>
            </Card>
            <Card tone="primary">
              <h3 style={{ fontSize: 'var(--text-h4)' }}>Primary card</h3>
              <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
                Green tint fading to white, used for the current context.
              </p>
            </Card>
          </div>
        </section>

        {/* Tabs */}
        <section className="ds-section">
          <div className="ds-section__head">
            <h2>Tabs</h2>
            <p className="ds-note">Arrow keys follow the visual order, which flips with direction.</p>
          </div>
          <Tabs
            label="Example tabs"
            value={tab}
            onChange={setTab}
            items={[
              { id: 'one', label: 'First', count: 0 },
              { id: 'two', label: 'Second', count: 0 },
              { id: 'three', label: 'Third' },
            ]}
          >
            <p style={{ color: 'var(--color-text-secondary)' }}>Panel content for “{tab}”.</p>
          </Tabs>
        </section>

        {/* Table */}
        <section className="ds-section">
          <div className="ds-section__head">
            <h2>Table</h2>
            <p className="ds-note">Placeholder cells only: this is a component specimen, not data.</p>
          </div>
          <DataTable<SpecimenRow>
            caption="Component specimen"
            rows={specimenRows}
            getRowId={(row) => row.id}
            columns={[
              { key: 'a', header: 'Column A', render: (row) => row.a },
              { key: 'b', header: 'Column B', render: (row) => row.b },
              { key: 'c', header: 'Column C', render: (row) => row.c, align: 'end' },
            ]}
          />
        </section>

        {/* States */}
        <section className="ds-section">
          <div className="ds-section__head">
            <h2>Empty, loading and error states</h2>
            <p className="ds-note">Every list and panel on the platform has all three.</p>
          </div>
          <div className="stack" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
            <EmptyState
              title={locale === 'ar' ? 'لسه مفيش حاجة هنا' : 'Nothing here yet'}
              body={locale === 'ar' ? 'ده شكل الحالة الفاضية.' : 'This is what an empty state looks like.'}
              action={<Button size="sm" variant="secondary">Action</Button>}
            />
            <LoadingState label={locale === 'ar' ? 'بنجهّز البيانات…' : 'Loading…'} />
            <ErrorState
              title={locale === 'ar' ? 'مقدرناش نجيب البيانات' : 'We could not load this'}
              body={locale === 'ar' ? 'ده شكل حالة الخطأ.' : 'This is what an error state looks like.'}
              retryLabel={locale === 'ar' ? 'حاول تاني' : 'Try again'}
              onRetry={() => undefined}
            />
            <div className="ds-row">
              <Spinner />
              <Skeleton width={160} height={14} />
              <Skeleton width={90} height={14} />
            </div>
          </div>
        </section>

        {/* Modal */}
        <section className="ds-section">
          <div className="ds-section__head">
            <h2>Modal</h2>
            <p className="ds-note">A native dialog: focus is trapped, Escape closes it, and the page behind does not scroll.</p>
          </div>
          <Button variant="secondary" onClick={() => setModalOpen(true)}>
            Open modal
          </Button>
          <Modal
            open={modalOpen}
            onClose={() => setModalOpen(false)}
            title={locale === 'ar' ? 'نافذة تجريبية' : 'Example modal'}
            description={
              locale === 'ar'
                ? 'المحتوى بيقف في نص الشاشة، والإجراءات في الآخر.'
                : 'Content sits in the middle, actions at the end.'
            }
            footer={
              <>
                <Button variant="ghost" onClick={() => setModalOpen(false)}>
                  {locale === 'ar' ? 'إلغاء' : 'Cancel'}
                </Button>
                <Button onClick={() => setModalOpen(false)}>
                  {locale === 'ar' ? 'تأكيد' : 'Confirm'}
                </Button>
              </>
            }
          >
            <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
              {locale === 'ar'
                ? 'أي إجراء حساس بيتأكد من هنا قبل التنفيذ.'
                : 'Any sensitive action is confirmed here before it runs.'}
            </p>
          </Modal>
        </section>
      </div>
    </div>
  );
}
