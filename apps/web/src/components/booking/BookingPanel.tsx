import { useRef, useState, type FormEvent } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../auth/AuthContext';
import { api, ApiRequestError, newAttemptKey } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import { Badge, Button, Input, Select, Textarea , DateField } from '../ui/primitives';

/**
 * The three commitments a student can make from a listing: ask for a seat on a
 * ride, send a request on a flat, or order a meal from an offer. The page never
 * decides who may do this - it sends the request and shows what the API answered,
 * including the refusals (unverified account, no seats left, kitchen closed).
 */
type Mode = 'ride' | 'housing' | 'order';

type Done = { reference: string; note: string };

const COPY = {
  signInTitle: ['سجّل دخولك الأول', 'Sign in first'],
  signInBody: [
    'الطلب بيتبعت باسم حسابك، فلازم تدخل الأول. وبعد الدخول بنأكد بريدك قبل أول طلب.',
    'A request is sent from your own account, so sign in first. Once you are in, we confirm your email before your first request.',
  ],
  verifyTitle: ['وثّق حسابك الأول', 'Verify your account first'],
  verifyBody: [
    'لازم تأكيد بريدك قبل ما تبعت طلب لأي حد.',
    'Confirm your email before you send a request to anyone.',
  ],
  rideTitle: ['احجز مقعد', 'Book a seat'],
  housingTitle: ['ابعت طلب سكن', 'Send a housing request'],
  orderTitle: ['اطلب الأكلة', 'Order the meal'],
  seats: ['عدد المقاعد', 'Seats'],
  note: ['ملاحظة للسائق', 'Note for the driver'],
  message: ['رسالتك لصاحب العقار', 'Your message to the owner'],
  phone: ['رقم موبايل للتواصل', 'Contact mobile'],
  moveIn: ['تاريخ الاستلام المفضل', 'Preferred move-in'],
  quantity: ['الكمية', 'Quantity'],
  how: ['طريقة الاستلام', 'How you get it'],
  pickup: ['استلام من المكان', 'Pick up'],
  delivery: ['توصيل', 'Delivery'],
  orderNote: ['ملاحظة للمطبخ', 'Note for the kitchen'],
  street: ['العنوان بالتفصيل', 'Street address'],
  area: ['المنطقة', 'Area'],
  city: ['المدينة', 'City'],
  addressNote: ['علامة تساعد المندوب', 'Landmark for the courier'],
  submitRide: ['ابعت طلب المقعد', 'Send the seat request'],
  submitHousing: ['ابعت الطلب', 'Send the request'],
  submitOrder: ['أكّد الطلب', 'Place the order'],
  working: ['بنبعت…', 'Sending…'],
  doneRide: ['طلبك وصل للسائق', 'Your request reached the driver'],
  doneHousing: ['طلبك وصل لصاحب العقار', 'Your request reached the owner'],
  doneOrder: ['طلبك وصل للمطبخ', 'Your order reached the kitchen'],
  doneBody: [
    'الرقم المرجعي بتاعك محفوظ في لوحة حسابك، وتقدر تتابع منه الحالة.',
    'Your reference is saved in your dashboard, where you can follow the status.',
  ],
  dashboard: ['افتح لوحة حسابي', 'Open my dashboard'],
  when: ['اليوم والوقت', 'Day and time'],
  party: ['عدد الأفراد', 'How many'],
  full: ['الوقت ده متملي. جرّب وقت تاني.', 'That time is full. Try another.'],
  total: ['الإجمالي', 'Total'],
  deliveryFee: ['رسوم التوصيل', 'Delivery fee'],
  subtotal: ['قبل التوصيل', 'Before delivery'],
} as const;

const T = (key: keyof typeof COPY, ar: boolean) => (ar ? COPY[key][0] : COPY[key][1]);

export function BookingPanel({
  mode,
  targetId,
  restaurantId,
  price,
  unit,
  deliveryEnabled,
  deliveryFee,
  pickupEnabled,
}: {
  mode: Mode;
  targetId: string;
  restaurantId?: string | null;
  price: string | null;
  unit: string;
  deliveryEnabled?: boolean;
  deliveryFee?: string | null;
  pickupEnabled?: boolean;
}) {
  const { locale } = useLocale();
  const ar = locale === 'ar';
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const attemptKeyRef = useRef<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [quantity, setQuantity] = useState('1');
  /* A coupon the desk wrote: the page only shows the number the server computed,
     so what the student reads before pressing is what the order is charged. */
  const [coupon, setCoupon] = useState('');
  const [couponInfo, setCouponInfo] = useState<{ code: string; percent: number; discount: string; total: string } | null>(null);
  const [couponNote, setCouponNote] = useState<string | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [how, setHow] = useState<'PICKUP' | 'DELIVERY'>(
    pickupEnabled === false && deliveryEnabled ? 'DELIVERY' : 'PICKUP',
  );

  if (!user) {
    return (
      <section className="booking" aria-labelledby="booking-title">
        <h2 id="booking-title" className="booking__title">{T('signInTitle', ar)}</h2>
        <p className="booking__body">{T('signInBody', ar)}</p>
        <div className="booking__actions">
          <Button to={`/login?next=${encodeURIComponent(window.location.pathname)}`}>{ar ? 'دخول' : 'Sign in'}</Button>
          <Button variant="secondary" to="/register">{ar ? 'افتح حساب' : 'Create account'}</Button>
        </div>
      </section>
    );
  }

  /* The API lets a student book on a confirmed email alone; the screen must
     not ask for more than the server does. A provider needs the mobile too. */
  if (!user.emailVerified && user.role !== 'ADMIN') {
    return (
      <section className="booking" aria-labelledby="booking-title">
        <h2 id="booking-title" className="booking__title">{T('verifyTitle', ar)}</h2>
        <p className="booking__body">{T('verifyBody', ar)}</p>
        <div className="booking__actions">
          <Button to="/verify">{ar ? 'وثّق الحساب' : 'Verify my account'}</Button>
        </div>
      </section>
    );
  }

  if (done) {
    return (
      <section className="booking booking--done" aria-live="polite">
        <Badge tone="success">{ar ? 'تم' : 'Sent'}</Badge>
        <h2 className="booking__title">
          {T(mode === 'ride' ? 'doneRide' : mode === 'housing' ? 'doneHousing' : 'doneOrder', ar)}
        </h2>
        <p className="booking__ref">
          <span>{ar ? 'الرقم المرجعي' : 'Reference'}</span>
          <strong dir="ltr">{done.reference}</strong>
        </p>
        <p className="booking__body">{done.note}</p>
        <div className="booking__actions">
          <Button to="/dashboard/student">{T('dashboard', ar)}</Button>
          <Button variant="secondary" to={ar ? '/offers' : '/offers'}>{ar ? 'اتفرج على حاجة تانية' : 'Keep browsing'}</Button>
        </div>
      </section>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    /* The button already disables itself while busy; this closes the window
       between the click and that re-render. A second press must never be a
       second order (decision, 21 Dec 2026). */
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setFailure(null);
    setConflict(null);
    /* One key for this attempt: if the call fails and the student presses again,
       the API sees a retry of the same order, not a second one. It is dropped
       when the attempt succeeds, so a genuinely new order gets a new key. */
    const attemptKey = attemptKeyRef.current ?? newAttemptKey();
    attemptKeyRef.current = attemptKey;
    try {
      if (mode === 'ride') {
        const answer = await api.bookRide({
          tripId: targetId,
          seats: Number(form.get('seats') ?? 1),
          note: String(form.get('note') ?? '') || undefined,
        }, attemptKey);
        attemptKeyRef.current = null;
        setDone({ reference: answer.booking.reference, note: T('doneBody', ar) });
      } else if (mode === 'housing') {
        const answer = await api.requestHousing({
          propertyId: targetId,
          message: String(form.get('message') ?? '') || undefined,
          contactPhone: String(form.get('phone') ?? ''),
          preferredMoveIn: String(form.get('moveIn') ?? '') || undefined,
        }, attemptKey);
        attemptKeyRef.current = null;
        setDone({ reference: answer.request.reference, note: T('doneBody', ar) });
      } else {
        const delivery = how === 'DELIVERY';
        const answer = await api.orderFood({
          offerId: targetId,
          quantity: quantitySent,
          fulfillmentType: how,
          note: String(form.get('note') ?? '') || undefined,
          couponCode: coupon.trim() ? coupon.trim() : undefined,
          address: delivery
            ? {
                line1: String(form.get('line1') ?? ''),
                area: String(form.get('area') ?? ''),
                city: String(form.get('city') ?? 'Tanta'),
                notes: String(form.get('addressNote') ?? '') || undefined,
                phone: String(form.get('phone') ?? ''),
              }
            : undefined,
        }, attemptKey);
        attemptKeyRef.current = null;
        setDone({
          reference: answer.order.reference,
          note: `${ar ? 'الإجمالي' : 'Total'} ${formatMoney(answer.order.total, locale)}`,
        });
      }
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'CONFLICT') {
        /* The API answers in English codes; the screen answers in Arabic. An
           English sentence under an Arabic button reads as a broken page. */
        const known: Record<string, [string, string]> = {
          'You already have a seat request on that ride.': [
            'انت عملت طلب على الرحلة دي بالفعل. تقدر تلاقيه في حسابك.',
            'You already asked for a seat on that ride. It is in your account.',
          ],
          'That ride is full.': ['الرحلة اتملت.', 'That ride is full.'],
        };
        const translated = known[error.message];
        setConflict(translated ? translated[ar ? 0 : 1] : ar ? 'الطلب مش متاح دلوقتي.' : error.message);
      } else if (error instanceof ApiRequestError && error.code === 'FORBIDDEN') {
        /* A guest and an unverified student are two different people with two
           different next steps (review, 23 Dec 2026). */
        setFailure(
          user
            ? ar ? 'لازم توثّق حسابك قبل الطلب.' : 'Verify your account before sending this.'
            : ar ? 'سجّل دخول الأول، وبعدها ابعت الطلب.' : 'Sign in first, then send the request.',
        );
      } else if (error instanceof ApiRequestError && error.code === 'UNAUTHORIZED') {
        setFailure(ar ? 'الدخول انتهى، سجّل دخولك تاني.' : 'Your session ended. Sign in again.');
      } else {
        setFailure(ar ? 'الطلب مابعتش. جرّب تاني.' : 'The request did not go through. Try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  /* Money is counted in piastres, not in floating point: 19.99 × 3 used to read
     59.970000000000006 on the checkout line (review, 22 Dec 2026). */
  const piastres = (value: string | number | null | undefined) => Math.round(Number(value ?? 0) * 100);
  /* One number, shown and sent: the screen used to round for the total and post
     the raw field, so a typed 1.5 or 999999 left as it was typed (review,
     23 Dec 2026). */
  const quantitySent = Math.min(20, Math.max(1, Math.trunc(Number(quantity) || 1)));
  const line = mode === 'order' && price ? piastres(price) * quantitySent : null;
  const fee = mode === 'order' && how === 'DELIVERY' && deliveryFee ? piastres(deliveryFee) : 0;
  const money = (cents: number) => (cents / 100).toFixed(2);

  return (
    <form className="booking" onSubmit={submit} aria-labelledby="booking-title" noValidate>
      <h2 id="booking-title" className="booking__title">
        {T(mode === 'ride' ? 'rideTitle' : mode === 'housing' ? 'housingTitle' : 'orderTitle', ar)}
      </h2>
      {price && (
        <p className="booking__price">
          <span className="result-card__price">{formatMoney(price, locale)}</span>
          <span className="result-card__unit">{unit}</span>
        </p>
      )}
      {mode === 'ride' && (
        <>
          <Input name="seats" type="number" min={1} max={4} defaultValue={1} required label={T('seats', ar)} />
          <Textarea name="note" rows={3} maxLength={400} label={T('note', ar)} />
        </>
      )}
      {mode === 'housing' && (
        <>
          <Input name="phone" type="tel" required defaultValue={user.phone ?? ''} label={T('phone', ar)} hint={ar ? 'بتبعت لصاحب العقار بس.' : 'Shared with the owner only.'} />
          <DateField name="moveIn" label={T('moveIn', ar)} locale={ar ? 'ar' : 'en'} />
          <Textarea name="message" rows={4} maxLength={600} label={T('message', ar)} />
        </>
      )}
      {mode === 'order' && (
        <>
          <Input name="quantity" type="number" min={1} max={20} value={quantity} onChange={(e) => setQuantity(e.target.value)} label={T('quantity', ar)} />
          <Select name="how" label={T('how', ar)} value={how} onChange={(e) => setHow(e.target.value as 'PICKUP' | 'DELIVERY')}>
            {pickupEnabled !== false && <option value="PICKUP">{T('pickup', ar)}</option>}
            {deliveryEnabled && <option value="DELIVERY">{T('delivery', ar)}</option>}
          </Select>
          {how === 'DELIVERY' && (
            <>
              <Input name="line1" required minLength={4} maxLength={160} label={T('street', ar)} />
              <Input name="area" required minLength={2} maxLength={80} label={T('area', ar)} defaultValue={ar ? 'شارع الجيش' : 'El Geish'} />
              <Input name="city" required defaultValue="Tanta" label={T('city', ar)} />
              <Input name="phone" type="tel" required defaultValue={user.phone ?? ''} label={T('phone', ar)} />
              <Input name="addressNote" maxLength={200} label={T('addressNote', ar)} />
            </>
          )}
          <Textarea name="note" rows={3} maxLength={400} label={T('orderNote', ar)} />
          <div className="booking__coupon">
            <Input
              name="couponCode"
              value={coupon}
              onChange={(event) => { setCoupon(event.target.value.toUpperCase()); setCouponInfo(null); setCouponNote(null); }}
              label={ar ? 'كود خصم (اختياري)' : 'Discount code (optional)'}
              maxLength={24}
            />
            <Button
              type="button"
              variant="secondary"
              loading={couponBusy}
              onClick={async () => {
                if (!coupon.trim() || line === null) return;
                setCouponBusy(true);
                setCouponNote(null);
                try {
                  const answer = await api.checkCoupon(coupon.trim(), Number(money(line)));
                  setCouponInfo(answer.coupon);
                } catch (error) {
                  setCouponInfo(null);
                  setCouponNote(error instanceof ApiRequestError ? error.message : ar ? 'الكود مش شغال.' : 'That code does not work.');
                } finally {
                  setCouponBusy(false);
                }
              }}
            >
              {ar ? 'طبّق الكود' : 'Apply the code'}
            </Button>
          </div>
          {couponNote && <p className="booking__conflict" role="alert">{couponNote}</p>}
          {couponInfo && (
            <p className="booking__couponok" role="status">
              {ar ? `الكود ${couponInfo.code} بياخد ${couponInfo.percent}%` : `${couponInfo.code} takes ${couponInfo.percent}%`}
            </p>
          )}
          {line !== null && (
            <dl className="booking__total">
              <div><dt>{T('subtotal', ar)}</dt><dd>{formatMoney(money(line), locale)}</dd></div>
              {fee > 0 && <div><dt>{T('deliveryFee', ar)}</dt><dd>{formatMoney(money(fee), locale)}</dd></div>}
              {couponInfo && <div><dt>{ar ? 'الخصم' : 'Discount'}</dt><dd>− {formatMoney(couponInfo.discount, locale)}</dd></div>}
              <div className="booking__grand">
                <dt>{T('total', ar)}</dt>
                <dd>{formatMoney(couponInfo ? (piastres(couponInfo.total) + fee) / 100 : money(line + fee), locale)}</dd>
              </div>
            </dl>
          )}
        </>
      )}
      {conflict && <p className="booking__conflict" role="alert">{conflict}</p>}
      {failure && <p className="booking__conflict" role="alert">{failure}</p>}
      <Button type="submit" loading={busy} block>
        {busy ? T('working', ar) : T(mode === 'ride' ? 'submitRide' : mode === 'housing' ? 'submitHousing' : 'submitOrder', ar)}
      </Button>
      <p className="booking__fine">
        {mode === 'ride' && (ar ? 'السواق بيرد على الطلب، والدفع مش مطلوب في النسخة دي.' : 'The driver answers the request. No payment is taken in this build.')}
        {mode === 'housing' && (ar ? 'الطلب مش حجز. صاحب العقار بيرد، وبعدها تتكلموا في التفاصيل.' : 'A request is not a booking. The owner answers, then you agree the details.')}
        {mode === 'order' && (ar ? 'الدفع كاش عند الاستلام في النسخة دي.' : 'Payment is cash on collection in this build.')}
      </p>
    </form>
  );
}
