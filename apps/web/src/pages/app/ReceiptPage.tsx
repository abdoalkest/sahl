import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { catalogRequest } from '../../lib/api';
import { formatDay, formatMoney, formatNumber } from '../../lib/format';
import { statusText } from '../../lib/statusText';

/**
 * One transaction, on one page, the way a receipt is: what it was, when, how
 * much, and the lines it was made of. A student can print it or save it, and
 * the desk can read the same thing from the same record (owner, 23 Dec 2026).
 */

type Receipt = {
  kind: string; reference: string; title: string; place: string; at: string; status: string;
  total: string; currency: string;
  subtotal?: string | null;
  deliveryFee?: string | null;
  discount?: string | null;
  couponCode?: string | null;
  lines: Array<{ label: string; quantity: number; amount: string }>;
};

const WORDS: Record<string, [string, string]> = {
  NEW: ['تم الطلب', 'Ordered'], ACCEPTED: ['مقبول', 'Accepted'], PREPARING: ['بيتجهز', 'Preparing'],
  READY: ['جاهز', 'Ready'], OUT_FOR_DELIVERY: ['في الطريق', 'On the way'], ARRIVED: ['وصل', 'Arrived'],
  COMPLETED: ['اتسلّم', 'Delivered'], CANCELLED: ['ملغي', 'Cancelled'],
  REQUESTED: ['مستني موافقة السواق', 'Waiting for the driver'], REJECTED: ['مرفوض', 'Declined'],
  CANCELLED_BY_STUDENT: ['ملغي', 'Cancelled'], CANCELLED_BY_DRIVER: ['السواق لغى', 'Cancelled by the driver'],
  NO_SHOW: ['محدش حضرش', 'No-show'],
};

export function ReceiptPage({ kind }: { kind: 'order' | 'ride' }) {
  const { locale } = useLocale();
  const { id } = useParams();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [failed, setFailed] = useState(false);
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);

  useEffect(() => {
    if (!id) return;
    catalogRequest<{ receipt: Receipt }>(`/me/receipts/${kind}/${id}`).then((answer) => setReceipt(answer.receipt)).catch(() => setFailed(true));
  }, [kind, id]);

  return (
    <main className="receipt">
      <p className="receipt__crumb">
        <Link to="/dashboard/student">{L('يومي', 'My day')}</Link>
        <span aria-hidden="true"> › </span>
        {L('إيصال', 'Receipt')}
      </p>
      {failed && <p className="ledger__note ledger__note--error">{L('مش لاقيين الإيصال ده.', 'We could not find that receipt.')}</p>}
      {!receipt && !failed && <p className="ledger__empty">{L('بنجهز الإيصال…', 'Reading the receipt…')}</p>}
      {receipt && (
        <article className="receipt__sheet">
          <header>
            <p className="receipt__brand">{L('سهل', 'SAHL')}</p>
            <p className="receipt__ref">{receipt.reference}</p>
          </header>
          <h1>{receipt.title}</h1>
          <p className="receipt__meta">
            {receipt.place} · {formatDay(receipt.at, locale)} · {statusText(WORDS, receipt.status, locale)}
          </p>
          <ul className="receipt__lines">
            {receipt.lines.map((line, index) => (
              <li key={`${line.label}-${index}`}>
                <span>{formatNumber(line.quantity, locale)} × {line.label}</span>
                <b>{formatMoney(line.amount, locale)}</b>
              </li>
            ))}
          </ul>
          {/* Three lines that add up to the total: food, delivery, the coupon. */}
          {(receipt.discount || receipt.deliveryFee) && (
            <dl className="receipt__sum">
              {receipt.subtotal && (
                <div><dt>{L('الأكل', 'Food')}</dt><dd>{formatMoney(receipt.subtotal, locale)}</dd></div>
              )}
              {receipt.deliveryFee && Number(receipt.deliveryFee) > 0 && (
                <div><dt>{L('التوصيل', 'Delivery')}</dt><dd>{formatMoney(receipt.deliveryFee, locale)}</dd></div>
              )}
              {receipt.discount && Number(receipt.discount) > 0 && (
                <div><dt>{L('خصم', 'Discount')}{receipt.couponCode ? ` (${receipt.couponCode})` : ''}</dt><dd>−{formatMoney(receipt.discount, locale)}</dd></div>
              )}
            </dl>
          )}
          <p className="receipt__total">
            {L('الإجمالي', 'Total')} <b>{formatMoney(receipt.total, locale)}</b>
          </p>
          <button type="button" className="receipt__print" onClick={() => window.print()}>
            {L('اطبع أو احفظ PDF', 'Print or save as PDF')}
          </button>
        </article>
      )}
    </main>
  );
}
