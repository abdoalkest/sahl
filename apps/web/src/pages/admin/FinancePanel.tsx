import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError, type FinanceReport } from '../../lib/api';
import { formatMoney, formatNumber } from '../../lib/format';
import { OpsSection } from '../../components/layout/OpsShell';
import { DateField } from '../../components/ui/primitives';

/**
 * The money over a period the admin picks. Two figures, kept apart on purpose:
 * what students spent in the shops, and what the platform itself earned from
 * the cafes' code fees. The CSV is the same numbers as a file.
 */
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

export function FinancePanel() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [from, setFrom] = useState(daysAgo(30));
  const [to, setTo] = useState(today());
  const [report, setReport] = useState<FinanceReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    setError(null);
    api
      .finance(from, to)
      .then((result) => !cancelled && setReport(result.report))
      .catch((caught: unknown) => {
        if (cancelled) return;
        setReport(null);
        setError(caught instanceof ApiRequestError ? caught.message : L('مش قادرين نجيب الأرقام.', 'Could not read the figures.'));
      })
      .finally(() => !cancelled && setBusy(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, locale]);

  return (
    <OpsSection
      title={L('التقرير المالي', 'The money')}
      note={L(
        'إجمالي اللي اتصرف في المحلات، والرسوم المستحقة للمنصة من أكواد الكافيهات (تقديرية) — رقمين منفصلين.',
        'What students spent in the shops, and what the platform earned from the cafes’ code fees. Two separate figures.',
      )}
    >
      <div className="ops__arow">
        <label>
          {L('من', 'From')}
          <DateField name="from" label={locale === 'ar' ? 'من تاريخ' : 'From'} value={from} onChange={setFrom} locale={locale === 'ar' ? 'ar' : 'en'} yearsBack={2} />
        </label>
        <label>
          {L('لحد', 'To')}
          <DateField name="to" label={locale === 'ar' ? 'إلى تاريخ' : 'To'} value={to} onChange={setTo} locale={locale === 'ar' ? 'ar' : 'en'} yearsBack={2} />
        </label>
        <a
          className="sahl-btn sahl-btn--secondary sahl-btn--md"
          href={`/api/v1/admin/reports/finance?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&format=csv`}
          download
        >
          <span className="sahl-btn__label">{L('نزّل CSV', 'Download CSV')}</span>
        </a>
      </div>

      {busy && <p className="ops__state-line">{L('بنحسب', 'Counting')}</p>}
      {error && <p className="ops__error">{error}</p>}

      {report && !busy && (
        <>
          <div className="ops__tally">
            <span className="ops__tallyitem">
              <b>{formatMoney(report.orders.value, locale)}</b>
              <span>{L('قيمة الأوردرات', 'order value')}</span>
            </span>
            <span className="ops__tallyitem">
              <b>{formatNumber(report.orders.counted, locale)}</b>
              <span>{L('أوردر محسوب', 'orders counted')}</span>
            </span>
            <span className="ops__tallyitem">
              <b>{formatNumber(report.orders.completed, locale)}</b>
              <span>{L('خلصوا', 'completed')}</span>
            </span>
            <span className="ops__tallyitem">
              <b>{formatNumber(report.orders.cancelled, locale)}</b>
              <span>{L('ملغيين', 'cancelled')}</span>
            </span>
            <span className="ops__tallyitem">
              <b>{formatMoney(report.platform.feesOwed, locale)}</b>
              <span>{L('رسوم مستحقة (تقديرية)', 'fees owed (estimate)')}</span>
            </span>
            <span className="ops__tallyitem">
              <b>{formatNumber(report.platform.redeemedCodes, locale)}</b>
              <span>{L('كود اتستخدم', 'codes redeemed')}</span>
            </span>
            {/* Coupons used in the period. The shop pays them; the desk reads
                the figure as usage, not as a platform cost. */}
            {report.platform.couponDiscount && Number(report.platform.couponDiscount) > 0 && (
              <span className="ops__tallyitem">
                <b>{formatMoney(report.platform.couponDiscount, locale)}</b>
                <span>{L('خصم كوبونات (على المحلات)', 'coupon discounts (shop-paid)')}</span>
              </span>
            )}
          </div>
          <p className="ops__rowmeta">
            {L(
              'الرقم ده رسوم الأكواد اللي الكافيه بيدفعها للمنصة عن كل كود اتستخدم — تقديري، لأن المنصة لسه مفيش عندها وسيلة تحصيل وبتتفق مع الكافيه على التحصيل. قيمة الأوردرات فلوس بتتقبض في المحل، والمنصة مش بتستلمها.',
              'This figure is the fee a cafe owes for each code it accepts. It is an estimate: the platform has no way to collect it yet and settles with the cafe by hand. Order value is money taken in the shop; the platform never holds it.',
            )}
          </p>
        </>
      )}
    </OpsSection>
  );
}
