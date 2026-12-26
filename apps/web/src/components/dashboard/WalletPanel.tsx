import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { api } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { OpsEmpty, OpsSection } from '../layout/OpsShell';

/**
 * What the student has, and where it came from.
 *
 * A refund that only changes a booking's status leaves the student asking where
 * the money went. The balance is a number a person can read from across the
 * room, and every movement says which booking it belongs to (owner, 25 Dec
 * 2026).
 */
type Entry = { id: string; amount: number; reason: string; reference: string | null; note: string | null; noteEn: string | null; createdAt: string };

const REASONS: Record<string, [string, string]> = {
  RIDE_CANCEL: ['إلغاء حجز رحلة', 'Ride cancelled'],
  ORDER_CANCEL: ['إلغاء أوردر', 'Order cancelled'],
  HOUSING_CANCEL: ['إلغاء حجز سكن', 'Housing cancelled'],
  REFUND: ['استرداد', 'Refund'],
  SPEND: ['استخدام الرصيد', 'Spent'],
  TOPUP: ['شحن رصيد', 'Top-up'],
};

export function WalletPanel() {
  const { locale } = useLocale();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [state, setState] = useState<{ status: 'loading' | 'ready'; balance: number; entries: Entry[] }>({
    status: 'loading',
    balance: 0,
    entries: [],
  });

  useEffect(() => {
    let live = true;
    void api
      .wallet()
      .then((answer) => live && setState({ status: 'ready', balance: answer.balance, entries: answer.entries }))
      .catch(() => live && setState({ status: 'ready', balance: 0, entries: [] }));
    return () => {
      live = false;
    };
  }, []);

  /* Piastres on the wire, pounds on the screen: the server never sends a float
     and the screen never does arithmetic. */
  const pounds = (piastres: number) => (piastres / 100).toFixed(2);
  const money = (piastres: number) => L(`${formatNumber(Number(pounds(piastres)), locale)} جنيه`, `EGP ${formatNumber(Number(pounds(piastres)), locale)}`);

  return (
    <OpsSection
      title={L('رصيدي في سهل', 'My balance on SAHL')}
      note={L('أي مبلغ رجع من إلغاء بيبان هنا، وينفع في أي خدمة تانية.', 'Anything refunded from a cancellation lands here and works on any service.')}
    >
      {state.status === 'loading' ? (
        <p className="ops__note">{L('بنقرا رصيدك…', 'Reading your balance…')}</p>
      ) : (
        <>
          <div className="wallet__head">
            <p className="wallet__amount">{money(state.balance)}</p>
            <p className="wallet__label">{L('متاح للاستخدام', 'available to use')}</p>
          </div>
          {state.entries.length === 0 ? (
            <OpsEmpty
              title={L('مفيش رصيد لسه', 'No balance yet')}
              note={L('لو لغيت حجز مدفوع، المبلغ بيرجع هنا على طول.', 'Cancel a paid booking and the money comes back here.')}
            />
          ) : (
            <ul className="wallet__list">
              {state.entries.map((entry) => {
                const word = REASONS[entry.reason] ?? [entry.reason, entry.reason];
                const label = locale === 'ar' ? word[0] : word[1];
                return (
                  <li key={entry.id} className="wallet__row">
                    <div>
                      <p className="wallet__what">{label}</p>
                      <p className="wallet__meta">
                        {entry.reference ? <bdi>{entry.reference}</bdi> : null}
                        {entry.reference ? ' · ' : null}
                        {new Date(entry.createdAt).toLocaleDateString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB')}
                      </p>
                    </div>
                    <b className={entry.amount >= 0 ? 'wallet__in' : 'wallet__out'}>{money(entry.amount)}</b>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </OpsSection>
  );
}
