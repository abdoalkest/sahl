import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { ApiRequestError, catalogRequest } from '../../lib/api';
import { Button } from '../../components/ui/primitives';
import { OpsSection } from '../../components/layout/OpsShell';

/**
 * The pages a visitor reads. An admin edits the Arabic and the English here and
 * the site shows the new words on the next visit; nothing waits for a deploy.
 * A page nobody has touched keeps the words the web app ships with.
 */
type PageKey = 'about' | 'terms' | 'privacy' | 'refunds' | 'transport-policy' | 'payment-policy';
type Stored = { key: string; titleAr: string; titleEn: string; bodyAr: string; bodyEn: string; updatedAt: string };

const KEYS: Array<{ key: PageKey; ar: string; en: string }> = [
  { key: 'about', ar: 'عن سهل', en: 'About SAHL' },
  { key: 'terms', ar: 'الشروط والأحكام', en: 'Terms' },
  { key: 'privacy', ar: 'سياسة الخصوصية', en: 'Privacy' },
  { key: 'refunds', ar: 'سياسة الاسترجاع والإلغاء', en: 'Refunds and cancellation' },
  { key: 'transport-policy', ar: 'سياسة المواصلات', en: 'Transport policy' },
  { key: 'payment-policy', ar: 'سياسة الدفع', en: 'Payment policy' },
];

export function AdminPagesPanel() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [open, setOpen] = useState<PageKey | null>(null);
  const [stored, setStored] = useState<Record<string, Stored>>({});
  const [form, setForm] = useState({ titleAr: '', titleEn: '', bodyAr: '', bodyEn: '' });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    catalogRequest<{ pages: Stored[] }>('/admin/pages')
      .then((result) => setStored(Object.fromEntries(result.pages.map((page) => [page.key, page]))))
      .catch(() => undefined);
  }, []);

  function edit(key: PageKey) {
    setOpen(key);
    setNotice(null);
    setError(null);
    const current = stored[key];
    setForm({
      titleAr: current?.titleAr ?? '',
      titleEn: current?.titleEn ?? '',
      bodyAr: current?.bodyAr ?? '',
      bodyEn: current?.bodyEn ?? '',
    });
  }

  async function save() {
    if (!open) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const result = await catalogRequest<{ page: Stored }>(`/admin/pages/${open}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(form),
      });
      setStored({ ...stored, [result.page.key]: result.page });
      setNotice(L('الصفحة اتحفظت، والزائر هيشوف النسخة دي على طول.', 'The page is saved, and a visitor sees this version right away.'));
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : L('الحفظ ما تمّش.', 'The save did not go through.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <OpsSection
      title={L('صفحات الموقع', 'The site’s pages')}
      note={L(
        'عن سهل، الشروط، الخصوصية، الاسترجاع، المواصلات، الدفع — تعديلها هنا بيظهر للزائر من غير نشر جديد.',
        'About, terms, privacy, refunds, transport and payment — editing them here shows to visitors without a new release.',
      )}
    >
      <div className="ops__list">
        {KEYS.map((item) => {
          const page = stored[item.key];
          return (
            <article className="ops__row" key={item.key}>
              <div className="ops__rowmain pages__row">
                <b>{L(item.ar, item.en)}</b>
                <small className="pages__meta">
                  {page
                    ? L(`اتعدلت ${new Date(page.updatedAt).toLocaleDateString('ar-EG-u-nu-latn')}`, `edited ${new Date(page.updatedAt).toLocaleDateString('en-GB')}`)
                    : L('لسه بالنسخة الافتراضية', 'still the written default')}
                </small>
              </div>
              <span className="ops__rowact">
                <Button size="sm" variant="secondary" onClick={() => edit(item.key)}>
                  {L('عدّل', 'Edit')}
                </Button>
              </span>
            </article>
          );
        })}
      </div>

      {open && (
        <form
          className="sahl-card pages__editor"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
            noValidate
          >
          <h3 className="pages__title">{L(KEYS.find((item) => item.key === open)?.ar ?? '', KEYS.find((item) => item.key === open)?.en ?? '')}</h3>
          <label className="ops__field">
            <span>{L('العنوان بالعربي', 'Arabic title')}</span>
            <input value={form.titleAr} onChange={(event) => setForm({ ...form, titleAr: event.target.value })} minLength={2} maxLength={120} required />
          </label>
          <label className="ops__field">
            <span>{L('العنوان بالإنجليزي', 'English title')}</span>
            <input value={form.titleEn} onChange={(event) => setForm({ ...form, titleEn: event.target.value })} minLength={2} maxLength={120} required dir="ltr" />
          </label>
          <label className="ops__field ops__field--wide">
            <span>{L('النص بالعربي', 'Arabic text')}</span>
            <textarea value={form.bodyAr} onChange={(event) => setForm({ ...form, bodyAr: event.target.value })} rows={8} minLength={20} maxLength={8000} required />
          </label>
          <label className="ops__field ops__field--wide">
            <span>{L('النص بالإنجليزي', 'English text')}</span>
            <textarea value={form.bodyEn} onChange={(event) => setForm({ ...form, bodyEn: event.target.value })} rows={8} minLength={20} maxLength={8000} required dir="ltr" />
          </label>
          <div className="ops__arow">
            <Button type="submit" loading={busy}>{L('احفظ الصفحة', 'Save the page')}</Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(null)}>{L('اقفل', 'Close')}</Button>
          </div>
          <p className="ops__rowmeta">
            {L('سطر فاضي بين الفقرات يخليها فقرات منفصلة.', 'A blank line between paragraphs keeps them separate.')}
          </p>
          {notice && <p className="ops__notice">{notice}</p>}
          {error && <p className="ops__error">{error}</p>}
        </form>
      )}
    </OpsSection>
  );
}
