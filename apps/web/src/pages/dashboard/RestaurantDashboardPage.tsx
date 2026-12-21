import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { api, ApiRequestError, type RestaurantDashboard } from '../../lib/api';
import { placeLabel } from '../../lib/places';
import { formatMoney, formatNumber, moneyParts } from '../../lib/format';
import { AdminOffersPanel } from './AdminOffersPanel';
import { CafeCodesPanel } from '../../components/cafe/CafeCodesPanel';
import { ShopLogoField } from '../../components/cafe/ShopLogoField';
import { TablesEditor } from '../../components/cafe/TablesEditor';
import { OpsShell, OpsSection, OpsEmpty } from '../../components/layout/OpsShell';
import { OFFER, ORDER, RESERVATION, VERIFICATION, clock, dayLine, today, word } from '../../lib/opsText';

export function RestaurantDashboardPage() {
  const { locale } = useLocale();
  const { state: authState } = useAuth();
  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  const [state, setState] = useState<{
    status: 'loading' | 'ready' | 'error';
    data?: RestaurantDashboard;
    message?: string;
  }>({ status: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /* An owner can hold more than one shop; the desk opens the one he picks. */
  const [shops, setShops] = useState<Array<{ id: string; name: string }>>([]);
  const [shopId, setShopId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .providerRestaurants()
      .then((answer) => {
        if (cancelled) return;
        setShops(answer.restaurants);
        setShopId((current) => current ?? answer.restaurants[0]?.id ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    api
      .restaurantDashboard(shopId)
      .then((data) => !cancelled && setState({ status: 'ready', data }))
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({
          status: 'error',
          message: error instanceof ApiRequestError ? error.message : L('حصل خطأ', 'Something went wrong'),
        });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shopId]);

  async function accept(id: string) {
    setBusy(id);
    setNotice(null);
    try {
      await api.acceptOrder(id);
      const fresh = await api.restaurantDashboard();
      setState({ status: 'ready', data: fresh });
      setNotice(L('قبلت الأوردر، ابدأ التجهيز.', 'Order accepted, start preparing.'));
    } catch (error) {
      setNotice(error instanceof ApiRequestError ? error.message : L('مقدرتش أنفذ الطلب', 'That did not go through'));
    } finally {
      setBusy(null);
    }
  }

  async function decideReservation(id: string, decision: 'ACCEPT' | 'DECLINE') {
    setBusy(id);
    setNotice(null);
    try {
      await api.decideReservation(id, decision);
      const fresh = await api.restaurantDashboard();
      setState({ status: 'ready', data: fresh });
      setNotice(decision === 'ACCEPT' ? L('الحجز اتأكد.', 'Booking confirmed.') : L('الحجز اعتذرت عنه.', 'Booking declined.'));
    } catch (error) {
      setNotice(error instanceof ApiRequestError ? error.message : L('مقدرتش أنفذ الطلب', 'That did not go through'));
    } finally {
      setBusy(null);
    }
  }

  async function advance(id: string, status: 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'COMPLETED') {
    setBusy(id);
    setNotice(null);
    try {
      await api.advanceOrder(id, status);
      const fresh = await api.restaurantDashboard();
      setState({ status: 'ready', data: fresh });
      setNotice(status === 'COMPLETED' ? L('الأوردر خلص، والكاش اتسجل مدفوع.', 'Order completed, cash recorded as paid.') : L('اتحرك للخطوة اللي بعدها.', 'Moved to the next step.'));
    } catch (error) {
      setNotice(error instanceof ApiRequestError ? error.message : L('مقدرتش أنفذ الطلب', 'That did not go through'));
    } finally {
      setBusy(null);
    }
  }

  const NEXT_STEP: Record<string, { to: 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'COMPLETED'; ar: string; en: string }> = {
    ACCEPTED: { to: 'PREPARING', ar: 'ابدأ التجهيز', en: 'Start preparing' },
    PREPARING: { to: 'READY', ar: 'جاهز', en: 'Ready' },
    READY: { to: 'COMPLETED', ar: 'اتسلّم', en: 'Handed over' },
    OUT_FOR_DELIVERY: { to: 'COMPLETED', ar: 'اتسلّم', en: 'Delivered' },
  };

  const data = state.data;
  const account = authState.status === 'signedIn' ? authState.me.user : null;
  const name = data?.business.name ?? account?.fullName ?? '';
  const initials = name.trim().charAt(0) || 'م';
  const live = data?.orders[0] ?? null;
  const verification = data?.business.verificationStatus ?? 'NOT_SUBMITTED';
  const liveAt = live ? clock(live.createdAt, locale) : null;

  return (
    <OpsShell
      eyebrow={L('مطعم · طنطا', 'Restaurant · Tanta')}
      title={name}
      initials={initials}
      meta={
        data ? (
          <>
            <span>{today(locale)}</span>
            {data.business.area && (
              <span>
                {placeLabel(data.business.area, locale)}
                {locale === 'ar' ? '، ' : ', '}
                {placeLabel('Tanta', locale)}
              </span>
            )}
            <span>
              <b>{data.counts.approvedOffers}</b> {L('عرض منشور', 'published offers')}
            </span>
          </>
        ) : (
          <span>{today(locale)}</span>
        )
      }
      status={{
        text: word(VERIFICATION, verification, locale),
        tone: verification === 'VERIFIED' ? 'ok' : verification === 'NOT_SUBMITTED' ? 'warn' : 'quiet',
        to: verification === 'VERIFIED' ? undefined : '/dashboard/verification',
      }}
    >
      {shops.length > 1 && (
        <div className="ops__shopswitch">
          <label>
            <span>{L('المحل', 'Shop')}</span>
            <select value={shopId ?? ''} onChange={(event) => setShopId(event.target.value)}>
              {shops.map((shop) => (
                <option key={shop.id} value={shop.id}>
                  {shop.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {state.status === 'loading' && <p className="ops__state-line">{L('بنجهز صفحتك', 'Reading your page')}</p>}
      {state.status === 'error' && <p className="ops__error">{state.message}</p>}
      {notice && <p className="ops__state-line">{notice}</p>}

      {data && (
        <div className="ops__two">
          <div className="ops__side">
            {live && liveAt ? (
              <section className="ops__anchor" aria-label={L('أوردر شغال', 'An order in progress')}>
                <p className="ops__alabel">{L('أوردر شغال', 'In the kitchen now')}</p>
                <h2 className="ops__atitle">
                  {live.firstItem ?? L('أوردر', 'Order')} · {live.student}
                </h2>
                <div className="ops__atime">
                  <b>{moneyParts(live.total, locale).amount}</b>
                  <span>
                    {moneyParts(live.total, locale).unit} · {word(ORDER, live.status, locale)}
                  </span>
                </div>
                <p className="ops__aline">
                  {L(
                    `${live.reference} · ${live.fulfillmentType === 'PICKUP' ? 'استلام من المطعم' : 'توصيل للطالب'}، وصل ${liveAt.time} ${liveAt.meridiem}.`,
                    `${live.reference} · ${live.fulfillmentType === 'PICKUP' ? 'Pickup' : 'Delivery'}, placed at ${liveAt.time} ${liveAt.meridiem}.`,
                  )}
                </p>
                <div className="ops__arow">
                  <a className="ops__act ops__act--solid" href="#orders">
                    {L('كل الأوردرات', 'All orders')}
                  </a>
                  {live.status === 'NEW' && (
                    <button
                      type="button"
                      className="ops__act"
                      disabled={busy === live.id}
                      onClick={() => void accept(live.id)}
                    >
                      {L('اقبل الأوردر', 'Accept order')}
                    </button>
                  )}
                </div>
              </section>
            ) : (
              <OpsEmpty
                title={L('مفيش أوردر شغال', 'Nothing in the kitchen')}
                note={L('لما طالب يطلب من عرض منشور، الأوردر يظهر هنا.', 'When a student orders a published offer, it appears here.')}
              />
            )}

            <div className="ops__figures">
              <div className="ops__fig">
                <p className="ops__figvalue">
                  {data.counts.inProgress}
                  <small>{L('أوردر', 'orders')}</small>
                </p>
                <p className="ops__figlabel">{L('شغال دلوقتي', 'in progress')}</p>
              </div>
              <div className="ops__fig">
                <p className="ops__figvalue">
                  {data.counts.approvedOffers}
                  <small>{L('عرض', 'offers')}</small>
                </p>
                <p className="ops__figlabel">{L('منشور للطلبة', 'live to students')}</p>
              </div>
              <div className="ops__fig ops__fig--accent">
                <p className="ops__figvalue">
                  {moneyParts(data.counts.sales ?? 0, locale).amount}
                  <small>{moneyParts(data.counts.sales ?? 0, locale).unit}</small>
                </p>
                <p className="ops__figlabel">{L('مبيعات الأوردرات المكتملة', 'completed sales')}</p>
              </div>
            </div>
          </div>

          <div className="ops__main">
            <OpsSection
              title={L('الأوردرات', 'Orders')}
              note={data.counts.waiting > 0 ? L(`${data.counts.waiting} جديد`, `${data.counts.waiting} new`) : undefined}
            >
              {data.orders.length === 0 ? (
                <OpsEmpty
                  title={L('مفيش أوردرات لسه', 'No orders yet')}
                  note={L(
                    'الأوردرات بتيجي من العروض المنشورة، مش من قائمة أكل.',
                    'Orders come from published offers, never from a menu.',
                  )}
                />
              ) : (
                <div className="ops__list" id="orders">
                  {data.orders.map((order) => {
                    const at = clock(order.createdAt, locale);
                    return (
                      <article className="ops__row" key={order.id}>
                        <p className="ops__rowwhen">
                          {dayLine(order.createdAt, locale)} · {at.time} {at.meridiem}
                        </p>
                        <div>
                          <p className="ops__rowtitle">
                            {order.reference} · {order.student}
                          </p>
                          <p className="ops__rowmeta">
                            {order.fulfillmentType === 'PICKUP' ? L('استلام', 'Pickup') : L('توصيل', 'Delivery')}
                            {' · '}
                            {order.items
                              .map((item) => `${item.quantity} × ${item.title}`)
                              .join(' · ')}
                          </p>
                          {order.note && <p className="ops__rowmeta">{order.note}</p>}
                        </div>
                        <div className="ops__rowend">
                          <b>{formatMoney(order.total, locale)}</b>
                          <span className="ops__pill ops__pill--quiet">{word(ORDER, order.status, locale)}</span>
                          {(() => {
                            const step = NEXT_STEP[order.status];
                            if (!step) return null;
                            return (
                              <button
                                type="button"
                                className="ops__act"
                                disabled={busy === order.id}
                                onClick={() => void advance(order.id, step.to)}
                              >
                                {L(step.ar, step.en)}
                              </button>
                            );
                          })()}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </OpsSection>

            <OpsSection
              title={L('حجوزات الترابيزات', 'Table bookings')}
              note={
                data.reservations?.length
                  ? L(`${data.reservations.length} حجز`, `${data.reservations.length} bookings`)
                  : L(`${data.tables?.length ?? 0} ترابيزة`, `${data.tables?.length ?? 0} tables`)
              }
            >
              {!data.reservations?.length ? (
                <OpsEmpty
                  title={L('مفيش حجوزات لسه', 'No bookings yet')}
                  note={L(
                    `${data.tables?.length ?? 0} ترابيزة مفتوحة. الحجوزات اللي الطلبة بيعملوها تظهر هنا.`,
                    `${data.tables?.length ?? 0} tables are open. Student bookings land here.`,
                  )}
                />
              ) : (
                <div className="ops__list" id="reservations">
                  {data.reservations.map((row) => (
                    <article className="ops__row" key={row.id}>
                      <p className="ops__rowwhen">
                        {dayLine(row.startsAt, locale)} · {clock(row.startsAt, locale).time} {clock(row.startsAt, locale).meridiem}
                      </p>
                      <div>
                        <p className="ops__rowtitle">
                          {row.reference} · {row.student}
                        </p>
                        <p className="ops__rowmeta">
                          {L(`${row.partySize} أفراد`, `${row.partySize} people`)}
                          {row.table ? ` · ${L('ترابيزة', 'table')} ${row.table}` : ''}
                        </p>
                        {row.note && <p className="ops__rowmeta">{row.note}</p>}
                      </div>
                      <div className="ops__rowend">
                        <span className="ops__pill ops__pill--quiet">{word(RESERVATION, row.status, locale)}</span>
                        {row.status === 'REQUESTED' && (
                          <span className="cluster">
                            <button type="button" className="ops__act ops__act--solid" disabled={busy === row.id} onClick={() => void decideReservation(row.id, 'ACCEPT')}>
                              {L('أكّد', 'Confirm')}
                            </button>
                            <button type="button" className="ops__act" disabled={busy === row.id} onClick={() => void decideReservation(row.id, 'DECLINE')}>
                              {L('اعتذر', 'Decline')}
                            </button>
                          </span>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </OpsSection>

            <OpsSection
              title={L('عروضك', 'Your offers')}
              note={data.offers.length ? L(`${data.offers.length} عرض`, `${data.offers.length} offers`) : undefined}
            >
              {data.offers.length === 0 ? (
                <OpsEmpty
                  title={L('مفيش عروض منشورة', 'No offers published')}
                  note={L('انشر عرض، وبعد موافقة الإدارة يظهر للطلبة.', 'Publish an offer and it goes live to students once approved.')}
                />
              ) : (
                <div className="ops__list">
                  {data.offers.map((offer) => (
                    <article className="ops__row" key={offer.id}>
                      <p className="ops__rowwhen">{word(OFFER, offer.status, locale)}</p>
                      <div>
                        <p className="ops__rowtitle">{offer.title}</p>
                        <p className="ops__rowmeta">
                          {offer.quantityAvailable === null
                            ? L('من غير حد للكمية', 'No quantity limit')
                            : L(
                                `${formatNumber(offer.quantityAvailable, locale)} متاح`,
                                `${formatNumber(offer.quantityAvailable, locale)} available`,
                              )}
                          {' · '}
                          {L(
                            `من ${dayLine(offer.startsAt, locale)} لحد ${dayLine(offer.endsAt, locale)}`,
                            `${dayLine(offer.startsAt, locale)} to ${dayLine(offer.endsAt, locale)}`,
                          )}
                        </p>
                      </div>
                      <div className="ops__rowend">
                        <b>{formatMoney(offer.price, locale)}</b>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </OpsSection>
          </div>
        </div>
      )}
      <TablesEditor />
      <ShopLogoField />
      <AdminOffersPanel scope="provider" />
      <CafeCodesPanel scope="cafe" />

      </OpsShell>
  );
}
