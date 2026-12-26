import { RoleReportsCard } from '../../components/dashboard/RoleReportsCard';
import { ProviderComplaintsCard } from '../../components/dashboard/ProviderComplaintsCard';
import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { api, ApiRequestError, uploadImage, type RestaurantDashboard } from '../../lib/api';
import { placeLabel } from '../../lib/places';
import { formatMoney, formatNumber, moneyParts } from '../../lib/format';
import { AdminOffersPanel } from './AdminOffersPanel';
import { ShopChatPanel } from '../../components/dashboard/ShopChatPanel';
import { CafeCodesPanel } from '../../components/cafe/CafeCodesPanel';
import { ShopLogoField } from '../../components/cafe/ShopLogoField';
import { StatementPanel } from '../../components/dashboard/StatementPanel';
import { VerificationPanel } from '../../components/provider/VerificationPanel';
import { CardSkeletons } from '../../components/ui/patterns';
import { ProviderReviewsCard } from '../../components/dashboard/ProviderReviewsCard';
import { ProviderAnalyticsCard } from '../../components/dashboard/ProviderAnalyticsCard';
import { OpsShell, OpsSection, OpsEmpty } from '../../components/layout/OpsShell';
import { LazyMount } from '../../components/layout/LazyMount';
import { RestaurantCharts } from './RestaurantCharts';
import { OFFER, ORDER, VERIFICATION, clock, dayLine, today, word } from '../../lib/opsText';
import { countLabel, figureUnit, figureValue } from '../../lib/plural';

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
  const [shops, setShops] = useState<Array<{ id: string; name: string; nameEn?: string | null }>>([]);
  const [shopId, setShopId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    api
      .restaurantDashboard(shopId)
      .then((data) => {
        if (cancelled) return;
        /* The page carries its own shop list now: one request, not two. The
           picker is filled without touching the chosen shop, because writing it
           here fired the same request a second time (review, 23 Dec 2026). */
        if (data.shops) setShops(data.shops);
        setState({ status: 'ready', data });
      })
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

  /* Proof of delivery: finishing an order that left for the door first asks
     where it was left and for a picture of it, because "delivered" with nothing
     behind it is a claim, not a record (owner, 23 Dec 2026). */
  const [proof, setProof] = useState<{ id: string; note: string; url: string | null; uploading: boolean } | null>(null);

  async function advance(
    id: string,
    status: 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'ARRIVED' | 'COMPLETED',
    evidence?: { proofUrl?: string; proofNote?: string },
  ) {
    setBusy(id);
    setNotice(null);
    try {
      await api.advanceOrder(id, status, evidence);
      const fresh = await api.restaurantDashboard();
      setState({ status: 'ready', data: fresh });
      setNotice(status === 'COMPLETED' ? L('الأوردر خلص، والكاش اتسجل مدفوع.', 'Order completed, cash recorded as paid.') : L('اتحرك للخطوة اللي بعدها.', 'Moved to the next step.'));
    } catch (error) {
      setNotice(error instanceof ApiRequestError ? error.message : L('مقدرتش أنفذ الطلب', 'That did not go through'));
    } finally {
      setBusy(null);
    }
  }

  /* The same edges the server allows, in the same order: a button that asks for
     a move the API refuses is a button that does not work (deploy review, 23 Dec
     2026). */
  const NEXT_STEP: Record<string, { to: 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'ARRIVED' | 'COMPLETED'; ar: string; en: string }> = {
    ACCEPTED: { to: 'PREPARING', ar: 'ابدأ التجهيز', en: 'Start preparing' },
    PREPARING: { to: 'READY', ar: 'جاهز', en: 'Ready' },
    READY: { to: 'OUT_FOR_DELIVERY', ar: 'خرج للتوصيل', en: 'Out for delivery' },
    OUT_FOR_DELIVERY: { to: 'ARRIVED', ar: 'وصل', en: 'Arrived' },
    ARRIVED: { to: 'COMPLETED', ar: 'اتسلّم', en: 'Delivered' },
  };

  const data = state.data;
  const account = authState.status === 'signedIn' ? authState.me.user : null;
  const name = (locale === 'en' ? data?.business.nameEn || data?.business.name : data?.business.name) ?? account?.fullName ?? '';
  const initials = name.trim().charAt(0) || 'م';
  /* The anchor card is the order in the kitchen now, not the last order ever:
     it kept showing a finished order as if it were still being prepared. */
  const live =
    data?.orders.find((order) =>
      ['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'].includes(order.status),
    ) ?? null;
  /* Until the page has its data the chip says nothing: it used to claim
     "verification not sent" while the answer was still on its way, which read
     as a wrong status for a shop the desk had already verified. */
  const verification = data?.business.verificationStatus ?? null;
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
      status={
        verification
          ? {
              text: word(VERIFICATION, verification, locale),
              tone: verification === 'VERIFIED' ? 'ok' : verification === 'NOT_SUBMITTED' ? 'warn' : 'quiet',
              to: verification === 'VERIFIED' ? undefined : '/dashboard/verification',
            }
          : undefined
      }
    >
      {shops.length > 1 && (
        <div className="ops__shopswitch">
          <label>
            <span>{L('المحل', 'Shop')}</span>
            <select value={shopId ?? shops[0]?.id ?? ''} onChange={(event) => setShopId(event.target.value)}>
              {shops.map((shop) => (
                <option key={shop.id} value={shop.id}>
                  {locale === 'en' ? shop.nameEn || shop.name : shop.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {state.status === 'loading' && !data && <CardSkeletons count={3} label={L('بنحدّث أرقامك…', 'Updating your numbers…')} />}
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
                title={L('مفيش أوردر شغّال دلوقتي', 'No orders in progress')}
                note={L('الطلبات اللي خلصت أو اتلغت في القايمة تحت.', 'Finished and cancelled orders are in the list below.')}
              />
            )}

            {Boolean(data.waitingElsewhere?.length) && (
              <div className="ops__notice ops__notice--warn">
                {data.waitingElsewhere!.map((shop) => (
                  <p key={shop.restaurantId}>
                    {L(
                      `عندك ${formatNumber(shop.count, locale)} طلب جديد مستني في «${shop.name}» — مش المحل المفتوح دلوقتي.`,
                      `${formatNumber(shop.count, locale)} new ${shop.count === 1 ? 'order is' : 'orders are'} waiting on «${shop.name}», not the shop open now.`,
                    )}{' '}
                    <button type="button" className="ops__act" onClick={() => setShopId(shop.restaurantId)}>
                      {L('افتح المحل ده', 'Open that shop')}
                    </button>
                  </p>
                ))}
              </div>
            )}
            <div className="ops__figures">
              <div className="ops__fig">
                <p className="ops__figvalue">
                  {figureValue(data.counts.inProgress, locale)}
                  <small>{figureUnit(data.counts.inProgress, { ar: 'أوردر', en: 'orders' }, locale)}</small>
                </p>
                <p className="ops__figlabel">{L('شغال دلوقتي', 'in progress')}</p>
              </div>
              <div className="ops__fig">
                <p className="ops__figvalue">
                  {figureValue(data.counts.approvedOffers, locale)}
                  <small>{figureUnit(data.counts.approvedOffers, { ar: 'عرض', en: 'offers' }, locale)}</small>
                </p>
                <p className="ops__figlabel">{L('منشور للطلبة', 'live to students')}</p>
              </div>
              <div className="ops__fig ops__fig--accent">
                <p className="ops__figvalue">
                  {moneyParts(data.counts.sales ?? 0, locale).amount}
                  <small>{moneyParts(data.counts.sales ?? 0, locale).unit}</small>
                </p>
                <p className="ops__figlabel">
                  {data.counts.salesScope === 'shop'
                    ? L('مبيعات الأوردرات المكتملة · المحل ده', 'completed sales · this shop')
                    : L('مبيعات الأوردرات المكتملة · كل محلاتك', 'completed sales · all your shops')}
                </p>
              </div>
            </div>
          </div>

          <div className="ops__main">
            <RestaurantCharts />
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
                              <>
                              <button
                                type="button"
                                className="ops__act"
                                disabled={busy === order.id}
                                onClick={() =>
                                  step.to === 'COMPLETED'
                                    ? setProof({ id: order.id, note: '', url: null, uploading: false })
                                    : void advance(order.id, step.to)
                                }
                              >
                                {L(step.ar, step.en)}
                              </button>
                              </>
                            );
                          })()}
                        </div>
                        {proof?.id === order.id && (
                          <div className="ops__form ops__form--proof">
                            <label className="ops__field">
                              <span>{L('سلمته فين؟', 'Where did you leave it?')}</span>
                              <input
                                value={proof.note}
                                onChange={(event) => setProof({ ...proof, note: event.target.value })}
                                placeholder={L('عند البواب · الأمن · الاستقبال', 'At the gate · security · reception')}
                                maxLength={300}
                              />
                            </label>
                            {/* The browser's own file button says "Choose File" in
                                English inside an Arabic page, so the input is hidden
                                behind a label that speaks the page's language. */}
                            <label className="ops__act ops__act--upload" style={{ cursor: 'pointer' }}>
                              {proof.url ? L('الصورة اترفعت · بدّلها', 'Photo uploaded · change it') : L('ارفع صورة التسليم (اختياري)', 'Upload a photo (optional)')}
                              <input
                                type="file"
                                hidden
                                accept="image/png,image/jpeg,image/webp"
                                onChange={async (event) => {
                                  const file = event.target.files?.[0];
                                  event.target.value = '';
                                  if (!file) return;
                                  setProof({ ...proof, uploading: true });
                                  try {
                                    const url = await uploadImage(file, 'OFFER');
                                    setProof((current) => (current ? { ...current, url, uploading: false } : current));
                                  } catch {
                                    setProof((current) => (current ? { ...current, uploading: false } : current));
                                  }
                                }}
                              />
                            </label>
                            {proof.uploading && <p className="ops__note">{L('بنرفع الصورة…', 'Uploading the photo…')}</p>}
                            <div className="ops__arow">
                              <button
                                type="button"
                                className="ops__act ops__act--solid"
                                disabled={busy === order.id || proof.note.trim().length < 3 || proof.uploading}
                                onClick={() => {
                                  void advance(order.id, 'COMPLETED', { proofNote: proof.note.trim(), ...(proof.url ? { proofUrl: proof.url } : {}) });
                                  setProof(null);
                                }}
                              >
                                {L('أكد التسليم', 'Confirm the delivery')}
                              </button>
                              <button type="button" className="ops__act" onClick={() => setProof(null)}>
                                {L('إلغاء', 'Cancel')}
                              </button>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </OpsSection>

            <OpsSection
              title={L('عروضك', 'Your offers')}
              note={data.offers.length ? `${data.offers.length} ${countLabel(data.offers.length, { ar: { one: 'عرض', two: 'عرضين', few: 'عروض', many: 'عرض' }, en: { one: 'offer', many: 'offers' } }, locale)}` : undefined}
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
        <LazyMount><RoleReportsCard /></LazyMount>
        <LazyMount><ProviderComplaintsCard /></LazyMount>
      </div>
      )}
      <ShopLogoField />
      {/* One request at a time: these panels sat in the same burst as the desk's
          own numbers and every one of them slowed to ten seconds (25 Dec 2026). */}
      <LazyMount><ShopChatPanel /></LazyMount>
      <LazyMount><AdminOffersPanel scope="provider" /></LazyMount>
      <LazyMount><CafeCodesPanel scope="cafe" /></LazyMount>

            <VerificationPanel role="RESTAURANT_OWNER" />

            <LazyMount><StatementPanel restaurantId={shopId} /></LazyMount>
            <LazyMount><ProviderAnalyticsCard restaurantId={shopId} /></LazyMount>
            <LazyMount><ProviderReviewsCard /></LazyMount>
    </OpsShell>
  );
}
