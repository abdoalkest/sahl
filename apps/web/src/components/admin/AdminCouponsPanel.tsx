import { useEffect, useState } from 'react';
import { api, ApiRequestError } from '../../lib/api';
import { useLocale } from '../../i18n/LocaleContext';
import { formatMoney } from '../../lib/format';
import { OpsEmpty, OpsSection } from '../layout/OpsShell';
import { DateField } from '../ui/primitives';

/**
 * Coupons: the desk writes a code, says what it takes off, how many times it can
 * be used, and when it stops. The list says how many times it has been spent so
 * far, because a code nobody can see the usage of is a code nobody can stop
 * (owner, 23 Dec 2026).
 */
type Row = { id: string; code: string; percent: number; maxUses: number | null; usedCount: number; minSubtotal: string | null; expiresAt: string | null; active: boolean; note: string | null };

export function AdminCouponsPanel() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [code, setCode] = useState('');
  const [percent, setPercent] = useState('10');
  const [maxUses, setMaxUses] = useState('');
  const [minSubtotal, setMinSubtotal] = useState('');
  const [expires, setExpires] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = () => {
    api
      .coupons()
      .then((answer) => setRows(answer.coupons))
      .catch(() => setRows([]));
  };
  useEffect(load, []);

  const create = async () => {
    setBusy(true);
    setNote(null);
    try {
      await api.createCoupon({
        code: code.trim().toUpperCase(),
        percent: Number(percent),
        ...(maxUses ? { maxUses: Number(maxUses) } : {}),
        ...(minSubtotal ? { minSubtotal: Number(minSubtotal) } : {}),
        ...(expires ? { expiresAt: new Date(`${expires}T23:59:00`).toISOString() } : {}),
      });
      setCode('');
      setMaxUses('');
      setMinSubtotal('');
      setExpires('');
      setNote(L('الكوبون اتكتب.', 'The coupon is written.'));
      load();
    } catch (error) {
      setNote(error instanceof ApiRequestError ? error.message : L('مش عارف أكتب الكوبون.', 'Could not write the coupon.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <OpsSection
      title={L('كوبونات', 'Coupons')}
      note={L('كود بنسبة، وسقف استخدام، وتاريخ بيقف عنده.', 'A code with a percentage, a ceiling, and a date it stops.')}
    >
      <div className="ops__form">
        <label className="ops__field">
          <span>{L('الكود', 'Code')}</span>
          <input value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="TANTA10" maxLength={24} dir="ltr" />
        </label>
        <label className="ops__field">
          <span>{L('النسبة %', 'Percent')}</span>
          <input value={percent} onChange={(event) => setPercent(event.target.value)} inputMode="numeric" />
        </label>
        <label className="ops__field">
          <span>{L('أقصى استخدام (اختياري)', 'Max uses (optional)')}</span>
          <input value={maxUses} onChange={(event) => setMaxUses(event.target.value)} inputMode="numeric" />
        </label>
        <label className="ops__field">
          <span>{L('أقل مبلغ للطلب (اختياري)', 'Minimum order (optional)')}</span>
          <input value={minSubtotal} onChange={(event) => setMinSubtotal(event.target.value)} inputMode="decimal" />
        </label>
        {/* The native date input prints mm/dd/yyyy inside an Arabic page, so the
            day, month and year are three selects in the page's own language. */}
        <DateField
          name="expires"
          label={L('يقف في (اختياري)', 'Stops on (optional)')}
          value={expires}
          onChange={setExpires}
          locale={locale === 'ar' ? 'ar' : 'en'}
          yearsForward={2}
        />
      </div>
      <div className="ops__arow">
        <button type="button" className="ops__act ops__act--solid" disabled={busy || code.trim().length < 3} onClick={() => void create()}>
          {L('اكتب الكوبون', 'Write the coupon')}
        </button>
      </div>
      {note && <p className="ops__notice" role="status">{note}</p>}

      {rows !== null && rows.length === 0 && (
        <OpsEmpty title={L('مفيش كوبونات', 'No coupons yet')} note={L('أول كود تكتبه هنا بيشتغل على طول.', 'The first code you write works at once.')} />
      )}
      <div className="ops__list">
        {(rows ?? []).map((row) => (
          <article className="ops__row" key={row.id}>
            <div>
              <p className="ops__rowtitle">
                <span dir="ltr">{row.code}</span> · {row.percent}%
                {!row.active && <span className="ops__pill ops__pill--quiet"> {L('موقوف', 'paused')}</span>}
              </p>
              <p className="ops__rowmeta">
                {L('اتستخدم', 'used')} {row.usedCount}
                {row.maxUses ? ` / ${row.maxUses}` : ''}
                {row.minSubtotal ? ` · ${L('أقل طلب', 'min')} ${formatMoney(row.minSubtotal, locale)}` : ''}
                {row.expiresAt ? ` · ${L('لحد', 'until')} ${new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeZone: 'Africa/Cairo' }).format(new Date(row.expiresAt))}` : ''}
              </p>
            </div>
            <div className="ops__rowend">
              <button
                type="button"
                className="ops__act"
                onClick={async () => {
                  await api.toggleCoupon(row.id).catch(() => undefined);
                  load();
                }}
              >
                {row.active ? L('وقفه', 'Pause') : L('شغّله', 'Resume')}
              </button>
            </div>
          </article>
        ))}
      </div>
    </OpsSection>
  );
}
