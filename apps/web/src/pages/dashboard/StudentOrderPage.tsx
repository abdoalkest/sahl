import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLocale } from '../../i18n/LocaleContext';
import { api, ApiRequestError, catalogRequest } from '../../lib/api';
import { formatDay, formatMoney, formatNumber } from '../../lib/format';
import { statusText } from '../../lib/statusText';
import { StudentBar } from '../../components/layout/StudentBar';
import { ServiceThreadPanel } from '../../components/service/ServiceThreadPanel';

/**
 * One order, read from the top: what was ordered, then the stages it went
 * through with the time of each. The stage it is on now is the only one in
 * ink; the ones it has not reached are pale. No map and no live position: the
 * stages are what the platform actually knows (owner, 23 Dec 2026).
 */

type Stage = { stage: string; at: string | null; done: boolean; current: boolean };
type Order = {
  id: string; reference: string; status: string; placedAt: string; total: string; currency: string;
  note: string | null; place: string; area: string; to: string;
  items: Array<{ id: string; name: string; quantity: number; price: string }>;
  canCancel: boolean; stages: Stage[]; cancelled: boolean;
};

const STAGE_WORDS: Record<string, [string, string]> = {
  NEW: ['تم الطلب', 'Ordered'],
  ACCEPTED: ['المطعم قبِل', 'Accepted'],
  PREPARING: ['بيتجهز', 'Being prepared'],
  READY: ['المندوب استلم', 'Picked up'],
  OUT_FOR_DELIVERY: ['في الطريق', 'On the way'],
  ARRIVED: ['وصل', 'Arrived'],
  COMPLETED: ['اتسلّم', 'Delivered'],
};

export function StudentOrderPage() {
  const navigate = useNavigate();
  const { locale } = useLocale();
  const { id } = useParams();
  const [order, setOrder] = useState<Order | null>(null);
  const [failed, setFailed] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundReason, setRefundReason] = useState('');
  const [refundMethod, setRefundMethod] = useState<'CASH' | 'WALLET' | 'BANK'>('CASH');
  const [refundNote, setRefundNote] = useState('');
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);

  useEffect(() => {
    if (!id) return;
    catalogRequest<Order>(`/me/orders/${id}`).then(setOrder).catch(() => setFailed(true));
  }, [id]);

  /* Cancelling is only possible while the food has not been picked up; the API
     refuses the rest, and the button is not drawn for it. */
  const cancel = async () => {
    if (!order) return;
    setBusy(true);
    try {
      await catalogRequest(`/me/orders/${order.id}/cancel`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() || undefined }) });
      setNote(L('الأوردر اتلغى.', 'The order was cancelled.'));
      setCancelOpen(false);
      const fresh = await catalogRequest<Order>(`/me/orders/${order.id}`);
      setOrder(fresh);
    } catch {
      setNote(L('مش عارف ألغي دلوقتي — جرّب تاني.', 'Could not cancel just now. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  /* Money back is a request with a reference and a decision, not a message in
     the chat: the desk answers it and the answer stays on the row. */
  const askRefund = async () => {
    if (!order) return;
    setBusy(true);
    try {
      const answer = await catalogRequest<{ refund: { reference: string } }>('/me/refunds', {
        method: 'POST',
        body: JSON.stringify({ kind: 'ORDER', refId: order.id, amount: order.total, method: refundMethod, reason: refundReason.trim() }),
      });
      setRefundNote(L(`طلب استرداد ${answer.refund.reference} اتسجل.`, `Refund request ${answer.refund.reference} is on file.`));
      setRefundOpen(false);
      setRefundReason('');
    } catch {
      setRefundNote(L('مش عارف أسجل طلب الاسترداد — جرّب تاني.', 'Could not record the refund request.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="day">
      <StudentBar />
      <main className="day__body">
        <p className="ledger__crumb">
          <Link to="/dashboard/student">{L('يومي', 'My day')}</Link>
          <span aria-hidden="true"> › </span>
          <Link to="/dashboard/student/orders">{L('أوردراتي', 'My orders')}</Link>
        </p>

        {failed && <p className="ledger__note ledger__note--error">{L('مش لاقيين الأوردر ده.', 'We could not find that order.')}</p>}
        {!order && !failed && <p className="ledger__empty">{L('بنقرا الأوردر…', 'Reading the order…')}</p>}

        {order && (
          <>
            <h1 className="ledger__title">{order.place}</h1>
            <p className="ledger__rowmeta">
              {order.reference} · {formatDay(order.placedAt, locale)} · {formatMoney(order.total, locale)}
            </p>

            {note && <p className="ledger__note" role="status">{note}</p>}
            <ul className="order__items">
              {order.items.map((item) => (
                <li key={item.id}>
                  <span>{formatNumber(item.quantity, locale)} × {item.name}</span>
                  <b>{formatMoney(item.price, locale)}</b>
                </li>
              ))}
            </ul>

            {order.cancelled ? (
              <p className="ledger__note">{L('الأوردر ملغي.', 'This order was cancelled.')}</p>
            ) : (
              <ol className="order__timeline" aria-label={L('مراحل الأوردر', 'Order stages')}>
                {order.stages.map((stage) => (
                  <li
                    key={stage.stage}
                    className={`order__stage${stage.done ? ' is-done' : ''}${stage.current ? ' is-now' : ''}`}
                    aria-current={stage.current ? 'step' : undefined}
                  >
                    <span className="order__dot" aria-hidden="true" />
                    <div>
                      <p className="order__stagename">{statusText(STAGE_WORDS, stage.stage, locale)}</p>
                      <p className="order__stagetime">
                        {stage.at
                          ? formatDay(stage.at, locale)
                          : stage.current
                            ? L('دلوقتي', 'Now')
                            : stage.done
                              ? L('خلصت', 'Done')
                              : L('لسه', 'Not yet')}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}

            <div className="order__tools">
              <Link className="ledger__ghost" to={`/receipt/order/${order.id}`}>{L('الإيصال', 'Receipt')}</Link>
              {refundNote ? (
                <p className="ledger__note" role="status">{refundNote}</p>
              ) : refundOpen ? (
                <div className="order__refund">
                  <label className="ledger__field">
                    <span>{L('سبب الاسترداد', 'Why the refund')}</span>
                    <textarea rows={2} value={refundReason} onChange={(event) => setRefundReason(event.target.value)} />
                  </label>
                  <label className="ledger__field">
                    <span>{L('طريقة الاسترداد', 'Refund method')}</span>
                    <select value={refundMethod} onChange={(event) => setRefundMethod(event.target.value as 'CASH' | 'WALLET' | 'BANK')}>
                      <option value="CASH">{L('كاش', 'Cash')}</option>
                      <option value="WALLET">{L('محفظة', 'Wallet')}</option>
                      <option value="BANK">{L('تحويل بنكي', 'Bank')}</option>
                    </select>
                  </label>
                  <div className="ledger__dialogactions">
                    <button type="button" className="ledger__ghost" onClick={() => setRefundOpen(false)}>{L('رجوع', 'Back')}</button>
                    <button type="button" className="ledger__danger" disabled={busy || refundReason.trim().length < 5} onClick={() => void askRefund()}>
                      {L('ابعت الطلب', 'Send the request')}
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" className="ledger__ghost" onClick={() => setRefundOpen(true)}>
                  {L('اطلب استرداد', 'Ask for a refund')}
                </button>
              )}
            </div>

            <ServiceThreadPanel scope="ORDER" refId={order.id} title={order.place} />

            {order.canCancel && (
              <div className="order__cancel">
                {cancelOpen ? (
                  <>
                    <label className="ledger__field">
                      <span>{L('السبب (اختياري)', 'Reason (optional)')}</span>
                      <textarea rows={2} value={reason} onChange={(event) => setReason(event.target.value)} />
                    </label>
                    <div className="ledger__dialogactions">
                      <button type="button" className="ledger__ghost" onClick={() => setCancelOpen(false)}>
                        {L('رجوع', 'Back')}
                      </button>
                      <button type="button" className="ledger__danger" disabled={busy} onClick={() => void cancel()}>
                        {L('ألغيه', 'Cancel it')}
                      </button>
                    </div>
                  </>
                ) : (
                  <button type="button" className="ledger__ghost" onClick={() => setCancelOpen(true)}>
                    {L('إلغاء الأوردر', 'Cancel this order')}
                  </button>
                )}
              </div>
            )}

            {/* The same lunch again, priced today: the order is rebuilt on the
                server from the menu as it stands now (owner, 23 Dec 2026). */}
            {!order.cancelled && (
              <div className="order__reorder">
                <button
                  type="button"
                  className="ledger__ghost"
                  disabled={reordering}
                  onClick={async () => {
                    setReordering(true);
                    try {
                      const answer = await api.reorder(order.id);
                      navigate(`/dashboard/student/orders/${answer.order.id}`);
                    } catch (error) {
                      setNote(error instanceof ApiRequestError ? error.message : L('مش عارف أكرر الطلب دلوقتي.', 'Could not repeat the order just now.'));
                    } finally {
                      setReordering(false);
                    }
                  }}
                >
                  {reordering ? L('بنكرر الطلب…', 'Repeating the order…') : L('اطلب نفس الطلب تاني', 'Order this again')}
                </button>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
